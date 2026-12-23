package dev.uidl.runtime

import dev.uidl.runtime.compose.UidlDocumentSession
import dev.uidl.runtime.compose.UidlRenderContext
import dev.uidl.runtime.compose.UidlRenderFailure
import dev.uidl.runtime.compose.UidlRenderedNode
import dev.uidl.runtime.compose.UidlTreeRenderer
import dev.uidl.runtime.model.UidlDocument
import dev.uidl.runtime.parser.UidlParser
import dev.uidl.runtime.spec.UidlException
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test

/** What a session adds to the shared `render` cases: rows that arrive, events, failures, limits. */
class DocumentSessionTest {

    private fun document(json: String): UidlDocument = UidlParser.parse("""{"version": "1.0", "id": "d", "name": "D", $json}""")

    private fun texts(node: UidlRenderedNode): List<Any?> =
        listOfNotNull(node.props["value"].takeIf { node.type == "Text" }) + node.children.flatMap(::texts)

    private val orders = document(
        """
        "state": {"picked": "none"},
        "dataSources": {"orders": {"${'$'}query": {"collection": "orders"}}},
        "root": {"id": "root", "type": "Column", "children": [
          {"id": "status", "type": "Text", "props": {"value": {"${'$'}bind": "state.${'$'}data.orders.status"}}},
          {"id": "picked", "type": "Text", "props": {"value": {"${'$'}bind": "state.picked"}}},
          {"id": "row", "type": "Button", "repeat": {"dataSource": "orders", "itemName": "order"},
           "props": {"label": {"${'$'}bind": "local.order.id"}},
           "events": {"onClick": {"setState": {"path": "picked", "value": {"literal": "a row"}}}}}
        ]}
        """
    )

    @Test
    fun `shows the rows the host hands over`() {
        val session = UidlDocumentSession(orders)
        assertThat(texts(session.render())).containsExactly("idle", "none")
        assertThat(session.render().children).hasSize(2)

        session.setRows("orders", listOf(mapOf("id" to "A-1"), mapOf("id" to "B-2")))
        val tree = session.render()
        assertThat(texts(tree)).containsExactly("success", "none")
        assertThat(tree.children.drop(2).map { it.props["label"] }).containsExactly("A-1", "B-2")

        val loaded = UidlDocumentSession(orders, data = mapOf("orders" to listOf(mapOf("id" to "C-3"))))
        assertThat(loaded.render().children.last().props["label"]).isEqualTo("C-3")
    }

    @Test
    fun `runs the event of one item of a repeat`() {
        val session = UidlDocumentSession(orders, data = mapOf("orders" to listOf(mapOf("id" to "A-1"))))
        session.render()
        session.click("row-repeat-0")
        assertThat(texts(session.render())).contains("a row")
        assertThatThrownBy { session.click("row-repeat-1") }.isInstanceOf(IllegalArgumentException::class.java)
    }

    @Test
    fun `reads the session and the route of the host`() {
        val document = document(
            """
            "root": {"id": "root", "type": "Row", "children": [
              {"id": "a", "type": "Text", "props": {"value": {"${'$'}bind": "session.user"}}},
              {"id": "b", "type": "Text", "props": {"value": {"${'$'}bind": "route.orderId"}}}
            ]}
            """
        )
        val session = UidlDocumentSession(document, session = mapOf("user" to "Ada"), route = mapOf("orderId" to "7"))
        assertThat(texts(session.render())).containsExactly("Ada", "7")
    }

    private val broken = document(
        """
        "definitions": {"loop": {"id": "loop", "type": "Row", "children": [{"id": "again", "type": "Row", "componentId": "loop"}]}},
        "root": {"id": "root", "type": "Column", "children": [
          {"id": "unknown", "type": "Hologram"},
          {"id": "nowhere", "type": "Row", "componentId": "missing"},
          {"id": "circle", "type": "Row", "componentId": "loop"},
          {"id": "fine", "type": "Text", "props": {"value": "fine"}}
        ]}
        """
    )

    @Test
    fun `leaves out what it cannot render and tells the host`() {
        val failures = mutableListOf<UidlRenderFailure>()
        val tree = UidlDocumentSession(broken, onFailure = failures::add).render()
        assertThat(tree.children.map { it.id }).containsExactly("circle", "fine")
        assertThat(tree.children[0].children).isEmpty()
        assertThat(failures.map { it.nodeId to it.code }).containsExactly(
            "unknown" to "UNSUPPORTED_COMPONENT",
            "nowhere" to "UNSUPPORTED_COMPONENT",
            "circle__again" to "DOCUMENT_VALIDATION"
        )
    }

    @Test
    fun `fails the render when the host does not ask for failures`() {
        assertThatThrownBy { UidlDocumentSession(broken).render() }
            .isInstanceOfSatisfying(UidlException::class.java) { assertThat(it.code).isEqualTo("UNSUPPORTED_COMPONENT") }
    }

    @Test
    fun `gives a hidden or repeated root as a container`() {
        val hidden = document(""""root": {"id": "root", "type": "Text", "visibility": {"condition": {"literal": false}}}""")
        assertThat(UidlTreeRenderer.render(hidden)).isEqualTo(UidlRenderedNode("root", "Container"))

        val repeated = document(""""root": {"id": "root", "type": "Text", "repeat": {"dataSource": [1, 2]}}""")
        assertThat(UidlTreeRenderer.render(repeated).children.map { it.id }).containsExactly("root-repeat-0", "root-repeat-1")
    }

    /** Definitions that each hold ten instances of the next: a few hundred bytes, 10^[levels] nodes. */
    private fun multiplying(levels: Int): UidlDocument {
        val instances = { name: String -> (0..9).joinToString { """{"id": "n$it", "type": "Row", "componentId": "$name"}""" } }
        val definitions = (1..levels).joinToString {
            """"d$it": {"id": "d", "type": "Row", "children": [${if (it == levels) "" else instances("d${it + 1}")}]}"""
        }
        return document(""""definitions": {$definitions}, "root": {"id": "root", "type": "Row", "componentId": "d1"}""")
    }

    @Test
    fun `refuses a document that renders too many nodes`() {
        assertThat(UidlTreeRenderer.render(multiplying(4)).children).hasSize(10)
        assertThatThrownBy { UidlTreeRenderer.render(multiplying(9)) }
            .isInstanceOfSatisfying(UidlException::class.java) { assertThat(it.code).isEqualTo("RENDER") }

        val state = emptyMap<String, Any?>()
        val strict = UidlRenderContext(state, mapOf("state" to state), { _, _, _ -> }, maxRenderedNodes = 100)
        assertThatThrownBy { UidlTreeRenderer.render(multiplying(4), context = strict) }.hasMessageContaining("100 nodes")
    }

    @Test
    fun `counts each pass on its own`() {
        val document = document(""""root": {"id": "root", "type": "Row", "children": [{"id": "a", "type": "Text"}]}""")
        val state = emptyMap<String, Any?>()
        val context = UidlRenderContext(state, mapOf("state" to state), { _, _, _ -> }, maxRenderedNodes = 2)
        repeat(3) {
            assertThat(UidlTreeRenderer.render(document, context = context).children).hasSize(1)
            assertThat(UidlTreeRenderer.renderNode(document.root, context, UidlTreeRenderer.defaultRegistry()).children).hasSize(1)
        }
    }

    @Test
    fun `refuses nodes that are nested too deep`() {
        val depth = 300
        val nested = """{"id": "n", "type": "Row", "children": [""".repeat(depth) + "]}".repeat(depth)
        assertThatThrownBy { UidlTreeRenderer.render(document(""""root": $nested""")) }.hasMessageContaining("deeper than 256")
    }

    @Test
    fun `an instance can take the children of its definition away`() {
        val document = document(
            """
            "definitions": {"card": {"id": "card", "type": "Row", "children": [{"id": "t", "type": "Text", "props": {"value": "default"}}]}},
            "root": {"id": "root", "type": "Column", "children": [
              {"id": "empty", "type": "Row", "componentId": "card", "children": []},
              {"id": "whole", "type": "Row", "componentId": "card"}
            ]}
            """
        )
        assertThat(UidlTreeRenderer.render(document).children.map { it.children.size }).containsExactly(0, 1)
    }

    @Test
    fun `still reads the names of earlier versions`() {
        val document = document(
            """
            "initialState": {"title": "Shop"},
            "components": {"line": {"id": "line", "type": "Text", "props": {"value": {"${'$'}bind": "local.fruit"}}}},
            "root": {"id": "root", "type": "Column", "children": [
              {"id": "title", "type": "Text", "props": {"value": {"${'$'}bind": "state.title"}}},
              {"id": "f", "type": "Text", "componentId": "line", "repeat": {"dataSource": ["apple", "pear"], "as": "fruit", "index": "place"}}
            ]}
            """
        )
        assertThat(texts(UidlTreeRenderer.render(document))).containsExactly("Shop", "apple", "pear")
    }
}
