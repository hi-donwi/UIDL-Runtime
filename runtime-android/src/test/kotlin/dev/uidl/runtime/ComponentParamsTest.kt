package dev.uidl.runtime

import dev.uidl.runtime.actions.HostRequest
import dev.uidl.runtime.actions.HostRequestHandler
import dev.uidl.runtime.compose.UidlDocumentSession
import dev.uidl.runtime.parser.UidlParser
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test

/** The parameters and the variants of a component, beside what `conformance/cases` asks for. */
class ComponentParamsTest {

    private fun session(definitions: Map<String, Any?>, root: Map<String, Any?>, state: Map<String, Any?> = emptyMap()) =
        UidlDocumentSession(
            UidlParser.parse(
                mapOf("version" to "1.0", "id" to "d", "name" to "d", "state" to state, "definitions" to definitions, "root" to root)
            )
        )

    private fun bind(path: String) = mapOf("\$bind" to path)

    /** A button that runs [action], which can read the parameter `x` that holds [value]. */
    private fun button(action: Any, value: Any?, state: Map<String, Any?> = emptyMap()) = session(
        mapOf(
            "button" to mapOf(
                "id" to "button", "type" to "Button",
                "params" to mapOf("x" to mapOf("type" to "object")),
                "events" to mapOf("onClick" to action)
            )
        ),
        mapOf("id" to "b", "type" to "Button", "componentId" to "button", "args" to mapOf("x" to value)),
        state
    ).also { it.render() }

    /** Definitions that each give the action they were given to the next one as [written]. */
    private fun passingOn(levels: Int, written: Any): Map<String, Any?> {
        val params = mapOf("x" to mapOf("type" to "action"))
        val last = mapOf("id" to "d", "type" to "Button", "params" to params, "events" to mapOf("onClick" to bind("param.x")))
        return (0 until levels).associate { level ->
            val next = mapOf("id" to "n", "type" to "Column", "componentId" to "d${level + 1}", "args" to mapOf("x" to written))
            "d$level" to mapOf("id" to "d", "type" to "Column", "params" to params, "children" to listOf(next))
        } + ("d$levels" to last)
    }

    @Test
    fun `refuses actions that grow with every component`() {
        val action = mapOf("setState" to mapOf("path" to "n", "value" to 1))
        val root = mapOf("id" to "r", "type" to "Column", "componentId" to "d0", "args" to mapOf("x" to action))
        val given = bind("param.x")
        for (twice in listOf(
            listOf(given, given),
            mapOf("if" to mapOf("condition" to mapOf("literal" to true), "then" to given, "else" to given))
        )) {
            assertThat(session(passingOn(4, twice), root).render().children).hasSize(1)
            assertThatThrownBy { session(passingOn(60, twice), root).render() }
                .isInstanceOfSatisfying(UidlException::class.java) { assertThat(it.code).isEqualTo(UidlErrorCodes.RENDER) }
        }
    }

    @Test
    fun `gives each row its own arguments and variant`() {
        val badge = mapOf(
            "id" to "badge", "type" to "Text",
            "params" to mapOf("tone" to mapOf("type" to "string", "default" to "good")),
            "variants" to mapOf("tone" to mapOf("bad" to mapOf("badge" to mapOf("props" to mapOf("value" to "bad"))))),
            "props" to mapOf("value" to "good")
        )
        val root = mapOf(
            "id" to "b", "type" to "Text", "componentId" to "badge", "args" to mapOf("tone" to bind("local.item")),
            "repeat" to mapOf("dataSource" to listOf("bad", "good", "unknown", null))
        )
        val shown = session(mapOf("badge" to badge), root).render().children
        assertThat(shown.map { it.props["value"] }).containsExactly("bad", "good", "good", "good")
    }

    @Test
    fun `writes data as data, also when it looks like a binding`() {
        val write = mapOf("setState" to mapOf("path" to "out", "value" to bind("param.x")))
        val data = bind("state.secret")
        val session = button(write, bind("state.data"), mapOf("data" to data, "secret" to 1))
        session.click("b")
        assertThat(session.actions.state["out"]).isEqualTo(data)
    }

    @Test
    fun `writes null for a parameter that holds nothing`() {
        val write = mapOf("setState" to mapOf("path" to "out", "value" to bind("param.x")))
        val session = button(write, null, mapOf("out" to 1))
        session.click("b")
        assertThat(session.actions.state).containsEntry("out", null)
    }

    @Test
    fun `calls only an address that the document wrote`() {
        val call = mapOf("api" to mapOf("url" to bind("param.x"), "method" to "GET"))
        val state = mapOf("url" to "https://a.example/state")
        for ((value, called) in listOf(
            "https://a.example/written" to listOf("https://a.example/written"),
            bind("state.url") to emptyList()
        )) {
            val urls = mutableListOf<String>()
            val session = button(call, value, state)
            session.actions.apiHosts = setOf("a.example")
            session.actions.onSnackbar = {}
            session.actions.onRequest = HostRequestHandler { request, reply ->
                urls += (request as HostRequest.Api).url
                reply.succeed()
            }
            session.click("b")
            assertThat(urls).isEqualTo(called)
        }
    }

    @Test
    fun `never runs an action that comes from the state`() {
        val action = mapOf("setState" to mapOf("path" to "n", "value" to 1))
        val session = button(listOf(bind("param.x")), bind("state.action"), mapOf("action" to action))
        session.click("b")
        assertThat(session.actions.state).doesNotContainKey("n")
    }
}
