package dev.uidl.runtime

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import dev.uidl.runtime.actions.ActionDispatcher
import dev.uidl.runtime.actions.ApiHosts
import dev.uidl.runtime.actions.HostFailure
import dev.uidl.runtime.actions.HostReply
import dev.uidl.runtime.actions.HostRequest
import dev.uidl.runtime.actions.HostRequestHandler
import dev.uidl.runtime.compose.UidlDocumentSession
import dev.uidl.runtime.parser.UidlParser
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import java.io.File

/** What a document asks its host to do, and what becomes of the answer. */
class HostRequestTest {

    private val state = mutableMapOf<String, Any?>("form" to mapOf("total" to 12))
    private val asked = mutableListOf<Pair<HostRequest, HostReply>>()
    private val messages = mutableListOf<String>()

    /** Answers later, as a host that calls a server does. */
    private val later = HostRequestHandler { request, reply -> asked += request to reply }

    private fun dispatcher(onRequest: HostRequestHandler? = later) =
        ActionDispatcher(state, mapOf("state" to state), onSnackbar = { messages += it }, onRequest = onRequest)

    private fun json(text: String): Any? = jacksonObjectMapper().readValue(text.replace('@', '$'), Any::class.java)

    private val save = json(
        """
        {"mutate": {
          "operation": "update", "collection": "invoices", "id": {"@bind": "event.id"}, "version": 3,
          "payload": {"total": {"@expr": {"@bind": "state.form.total"}}, "note": {"@bind": "event.note"}, "tags": ["a"]},
          "statusPath": "state.save.status", "errorPath": "save.error", "fieldErrorsPath": "save.fields",
          "resultPath": "save.result",
          "onSuccess": {"setState": {"path": "saved", "value": {"@bind": "event.id"}}},
          "onError": {"setState": {"path": "failure", "value": {"@bind": "event"}}}
        }}
        """
    )

    @Test
    fun `a mutate goes to the host and its result into the state`() {
        dispatcher().execute(save, mapOf("id" to "INV-1"))

        val (request, reply) = asked.single()
        // `note` leads to nothing, so the host does not take it for a null to write.
        assertThat(request).isEqualTo(
            HostRequest.Mutate("update", "invoices", "INV-1", mapOf("total" to 12, "tags" to listOf("a")), version = 3)
        )
        assertThat(state["save"]).isEqualTo(mapOf("status" to "loading", "error" to null, "fields" to emptyMap<String, Any?>()))

        reply.succeed(mapOf("id" to "INV-1", "version" to 4))
        reply.fail(HostFailure("a second answer does not count"))
        assertThat(state["save"]).isEqualTo(
            mapOf(
                "status" to "success", "error" to null, "fields" to emptyMap<String, Any?>(),
                "result" to mapOf("id" to "INV-1", "version" to 4)
            )
        )
        assertThat(state["saved"]).isEqualTo("INV-1")
        assertThat(messages).isEmpty()
    }

    @Test
    fun `a failure of the host is written, shown and followed`() {
        dispatcher().execute(save, mapOf("id" to "INV-1"))
        asked.single().second.fail(HostFailure("Changed by someone else", "conflict", mapOf("total" to "is stale")))

        assertThat(state["save"]).isEqualTo(
            mapOf("status" to "error", "error" to "Changed by someone else", "fields" to mapOf("total" to "is stale"))
        )
        assertThat(messages).containsExactly("Changed by someone else")
        @Suppress("UNCHECKED_CAST")
        val failure = state["failure"] as Map<String, Any?>
        assertThat(failure).containsEntry("success", false).containsEntry("code", "conflict")
            .containsEntry("error", "Changed by someone else").containsKeys("request", "fields")
        assertThat(state).doesNotContainKey("saved")
    }

    @Test
    fun `a refused command writes its field errors`() {
        dispatcher().execute(json("""{"command": {"name": "contact.save", "fieldErrorsPath": "save.fields"}}"""))
        assertThat(state["save"]).isEqualTo(mapOf("fields" to emptyMap<String, Any?>()))

        asked.single().second.fail(HostFailure("The email is taken", "conflict", mapOf("email" to "taken")))
        assertThat(state["save"]).isEqualTo(mapOf("fields" to mapOf("email" to "taken")))
    }

    @Test
    fun `what the handler throws before it answers is a failure of the request`() {
        dispatcher { _, _ -> error("offline") }.execute(save, mapOf("id" to 7))
        assertThat(messages).containsExactly("offline")
    }

    @Test
    fun `a request that is not whole does not reach the host`() {
        val dispatcher = dispatcher()
        for (action in listOf(
            """{"mutate": {"operation": "drop", "collection": "a", "id": 1}}""",
            """{"mutate": {"operation": "create", "collection": ""}}""",
            """{"mutate": {"operation": "delete", "collection": "a"}}""",
            """{"mutate": {"operation": "transition", "collection": "a", "id": 1}}""",
            """{"mutate": {"operation": "update", "collection": "a", "id": true}}""",
            """{"mutate": {"operation": "create", "collection": "a", "payload": [1]}}""",
            """{"mutate": {"operation": "create", "collection": "a", "version": "3"}}""",
            """{"command": {"payload": {}}}""",
            """{"download": {"url": {"@bind": "event.none"}}}""",
            """{"query": {"target": "none"}}"""
        )) {
            messages.clear()
            dispatcher.execute(json(action))
            assertThat(messages).describedAs(action).hasSize(1)
        }
        assertThat(asked).isEmpty()
    }

    @Test
    fun `a path a document may not write is refused before the host is asked`() {
        val before = state.toMap()
        for (kind in listOf("mutate", "command", "download")) {
            for (field in listOf("statusPath", "errorPath", "resultPath")) {
                for (path in listOf("@data.a.rows", "state.@data.a", "a.__proto__.b", "state.", 5)) {
                    val action = mapOf(kind to mapOf(field to (path as? String)?.replace('@', '$').let { it ?: path }))
                    assertThatThrownBy { dispatcher().execute(action) }.describedAs("$kind.$field $path")
                        .isInstanceOf(UidlException::class.java)
                        .extracting("code").isEqualTo(UidlErrorCodes.INVALID_STATE)
                }
            }
        }
        assertThat(asked).isEmpty()
        assertThat(state).isEqualTo(before)
    }

    @Test
    fun `a request is refused without a handler, and never in silence`() {
        dispatcher(onRequest = null).execute(json("""{"command": {"name": "invoice.post", "statusPath": "status"}}"""))
        assertThat(state["status"]).isEqualTo("error")
        assertThat(messages).hasSize(1)

        for (action in listOf("""{"command": {"name": "a"}}""", """{"query": {"target": "a"}}""", """{"api": {"url": "https://a.test"}}""")) {
            assertThatThrownBy { ActionDispatcher(state, emptyMap()).execute(json(action)) }
                .isInstanceOf(UidlException::class.java)
                .extracting("code").isEqualTo(UidlErrorCodes.RUNTIME)
        }
    }

    @Test
    fun `an action that fails after the answer leaves the answer as it was`() {
        val action = json("""{"command": {"name": "a", "statusPath": "status", "onSuccess": {"teleport": {}}}}""")
        val failures = mutableListOf<String>()
        val dispatcher = dispatcher()
        dispatcher.onActionError = { failures += it.code }
        dispatcher.execute(action)
        asked.single().second.succeed()

        assertThat(state["status"]).isEqualTo("success")
        assertThat(failures).containsExactly(UidlErrorCodes.UNKNOWN_ACTION)

        dispatcher.onActionError = null
        dispatcher.execute(action)
        assertThatThrownBy { asked.last().second.succeed() }.isInstanceOf(UidlException::class.java)
        assertThat(state["status"]).isEqualTo("success")
    }

    @Test
    fun `the handlers and names of earlier versions are still read`() {
        val calls = mutableListOf<Any?>()
        val dispatcher = ActionDispatcher(
            state, mapOf("state" to state),
            onNavigate = { route, params -> calls.add(listOf(route, params)) },
            onMutate = { mutation, payload -> calls.add(listOf(mutation, payload)); "done" },
            onCommand = { command, params -> calls.add(listOf(command, params)) },
            onDownload = { url, filename -> calls.add(listOf(url, filename)) }
        )
        dispatcher.execute(
            json(
                """
                [{"mutate": {"mutation": "approve", "payload": {"id": 1}, "resultPath": "result"}},
                 {"command": {"command": "print", "params": {"copies": 2}}},
                 {"command": {"name": "print"}},
                 {"download": {"url": "/a.pdf", "filename": "a.pdf"}},
                 {"navigate": "/home"},
                 {"navigate": {"route": "/orders", "params": {"id": 1}}}]
                """
            )
        )
        assertThat(calls).containsExactly(
            listOf("approve", mapOf("id" to 1)),
            listOf("print", mapOf("copies" to 2)),
            listOf("print", emptyMap<String, Any?>()),
            listOf("/a.pdf", "a.pdf"),
            listOf("/home", null),
            listOf("/orders", mapOf("id" to 1))
        )
        assertThat(state["result"]).isEqualTo("done")
    }

    @Test
    fun `navigate, showDialog and validate reach the host`() {
        val calls = mutableListOf<Any?>()
        val dispatcher = dispatcher()
        dispatcher.onNavigate = { route, params -> calls.add(listOf(route, params)) }
        dispatcher.onDialog = { title, content -> calls.add(listOf(title, content)) }
        dispatcher.onValidate = { fields -> calls.add(fields) }
        dispatcher.execute(
            json(
                """
                {"sequence": [
                  {"navigate": {"route": {"@bind": "event.route"}}},
                  {"navigate": {"route": {"name": "order", "params": {"id": {"@bind": "event.id"}}}}},
                  {"navigate": {"route": {"@bind": "event.none"}}},
                  {"showDialog": {"title": "Sure?", "content": "It is final."}},
                  {"validate": {"fields": ["name", "total"]}}
                ]}
                """
            ),
            mapOf("route" to "/orders", "id" to 7)
        )
        assertThat(calls).containsExactly(
            listOf("/orders", null),
            listOf("order", mapOf("id" to 7)),
            listOf("Sure?", "It is final."),
            listOf("name", "total")
        )
    }

    @Test
    fun `an api call reaches only the host names the host allows`() {
        val dispatcher = dispatcher()
        val call = json("""{"api": {"url": "https://api.example.com/v1", "method": "POST", "body": {"a": 1}, "dataSource": "answer"}}""")
        dispatcher.execute(call)
        assertThat(asked).isEmpty()

        dispatcher.apiHosts = setOf("*.example.com")
        dispatcher.execute(call)
        val (request, reply) = asked.single()
        assertThat(request).isEqualTo(HostRequest.Api("https://api.example.com/v1", "POST", mapOf("a" to 1)))
        reply.succeed(listOf(1, 2))
        assertThat(state["answer"]).isEqualTo(listOf(1, 2))

        asked.clear()
        dispatcher.apiOrigin = "https://api.example.com/"
        for (url in listOf("/v1/orders", "//evil.example/v1", "https://evil.example/")) {
            dispatcher.execute(mapOf("api" to mapOf("url" to url, "method" to "GET")))
        }
        assertThat(asked.map { it.first }).containsExactly(HostRequest.Api("https://api.example.com/v1/orders", "GET"))
    }

    /** The shared `action` cases ask a runtime to accept an action. This runs each of them as well. */
    @Test
    fun `runs every shared action case`() {
        val event = mapOf("id" to "INV-1", "value" to "Ada")
        val nothing = emptyMap<String, Any?>()
        val expected = mapOf(
            "api" to (listOf(HostRequest.Api("https://example.com/api/users", "GET")) to nothing),
            "command" to (listOf(HostRequest.Command("exportReport", mapOf("format" to "pdf"))) to nothing),
            "command-field-errors" to (
                listOf(HostRequest.Command("saveContact", mapOf("email" to "ada@example.test"))) to
                    mapOf("save" to mapOf("status" to "success", "error" to null, "fields" to emptyMap<String, Any?>()))
                ),
            "download-resolvable" to (
                listOf(HostRequest.Download("https://reports.example.com/invoice-march.xlsx", "invoice-march.xlsx")) to
                    mapOf("downloadStatus" to "success", "downloadError" to null)
                ),
            "mutate-resolvable" to (listOf(HostRequest.Mutate("update", "invoices", "INV-1", event)) to nothing),
            "navigate" to (listOf("/dashboard") to nothing),
            // The source is not one of a document here, so the action is refused.
            "query-target" to (listOf("\"query\" target \"invoices\" is not a \$query data source of the document") to nothing),
            // Its condition is outside the grammar of expressions.md, so it holds no value.
            "sequence-if" to (emptyList<Any?>() to nothing),
            "set-state" to (emptyList<Any?>() to mapOf("form" to mapOf("name" to "Ada"))),
            "show-dialog" to (listOf("Confirm: Are you sure?") to nothing),
            "show-snackbar" to (listOf("Operation completed") to nothing),
            "validate" to (listOf(listOf("name", "email")) to nothing)
        )
        val cases = File("../conformance/cases/action").listFiles().orEmpty()
            .map { jacksonObjectMapper().readValue(it, Map::class.java) }
        assertThat(cases.map { it["id"] }).containsExactlyInAnyOrderElementsOf(expected.keys)

        for (case in cases) {
            val calls = mutableListOf<Any?>()
            val state = mutableMapOf<String, Any?>()
            val dispatcher = ActionDispatcher(
                state, mapOf("state" to state),
                onNavigate = { route, _ -> calls.add(route) },
                onSnackbar = { calls.add(it) },
                onRequest = { request, reply -> calls.add(request); reply.succeed() },
                onDialog = { title, content -> calls.add("$title: $content") },
                onValidate = { calls.add(it) },
                apiHosts = setOf("example.com"),
                apiOrigin = "https://example.com"
            )
            dispatcher.execute(case["input"], event)
            assertThat(calls to state).describedAs(case["id"].toString()).isEqualTo(expected[case["id"]])
        }
    }

    @Test
    fun `reads the host of a plain address only`() {
        val hosts = mapOf(
            "https://api.example.com/v1?x=1" to "api.example.com",
            "HTTPS://API.example.com" to "api.example.com",
            "https://api.example.com:443/" to "api.example.com",
            "http://api.example.com:8080/" to "api.example.com:8080",
            "https://api.example.com#@evil.example" to "api.example.com",
            "https://api.example.com@evil.example/" to null,
            "https://evil.example\\@api.example.com/" to null,
            "https://evil.example\t.api.example.com/" to null,
            "https://api.example.com:/" to null,
            "https://[::1]/" to null,
            "https:///path" to null,
            "//api.example.com/" to null,
            "/v1/orders" to null,
            "file:///etc/passwd" to null,
            "javascript:alert(1)" to null
        )
        for ((url, host) in hosts) assertThat(runCatching { ApiHosts.hostOf(url) }.getOrNull()).describedAs(url).isEqualTo(host)

        assertThat(ApiHosts.allows("api.example.com", "x.api.example.com")).isFalse()
        assertThat(ApiHosts.allows("api.example.com", "api.example.com:8080")).isFalse()
        assertThat(ApiHosts.allows("*.example.com", "a.b.example.com")).isTrue()
        assertThat(ApiHosts.allows("*.example.com", "evilexample.com")).isFalse()
        assertThat(ApiHosts.allows("*.", "example.com")).isFalse()
    }

    private val orders = """
        {"version": "1.0.0", "id": "orders", "state": {"status": "open"},
         "dataSources": {
           "orders": {"@query": {"collection": "orders",
             "filters": [{"field": "status", "op": "eq", "value": {"@bind": "state.status"}}],
             "search": {"@bind": "state.search"}}},
           "fixed": [{"id": 1}]},
         "root": {"id": "root", "type": "Column", "children": [
           {"id": "reload", "type": "Button", "events": {"onClick": {"query": {"target": "orders",
             "onSuccess": {"setState": {"path": "loaded", "value": {"@bind": "event.0.id"}}},
             "onError": {"setState": {"path": "failed", "value": {"@bind": "event.error"}}}}}}},
           {"id": "closed", "type": "Button", "events": {"onClick": {"setState": {"path": "status", "value": "closed"}}}},
           {"id": "status", "type": "Text", "props": {"value": {"@bind": "state.@data.orders.status"}}},
           {"id": "total", "type": "Text", "props": {"value": {"@bind": "state.@data.orders.total"}}},
           {"id": "loaded", "type": "Text", "props": {"value": {"@bind": "state.loaded"}}},
           {"id": "failed", "type": "Text", "props": {"value": {"@bind": "state.failed"}}},
           {"id": "row", "type": "Text", "repeat": {"dataSource": "orders"}, "props": {"value": {"@bind": "local.item.id"}}}
         ]}}
    """

    private fun session() = UidlDocumentSession(UidlParser.parse(orders.replace('@', '$'))).also {
        it.actions.onRequest = later
        it.actions.onSnackbar = { message -> messages += message }
    }

    private fun texts(session: UidlDocumentSession): Map<String, Any?> =
        session.render().children.filter { it.type == "Text" }.associate { it.id to it.props["value"] }

    @Test
    fun `a session loads its sources and loads one again when its query changes`() {
        val session = session()
        session.loadSources()
        session.loadSources()
        val (request, reply) = asked.single()
        assertThat(request).isEqualTo(
            HostRequest.Query(
                "orders",
                mapOf("collection" to "orders", "filters" to listOf(mapOf("field" to "status", "op" to "eq", "value" to "open")))
            )
        )
        assertThat(texts(session)).containsEntry("status", "loading")

        reply.succeed(mapOf("rows" to listOf(mapOf("id" to "A-1")), "total" to 40))
        assertThat(texts(session)).containsEntry("status", "success").containsEntry("total", 40).containsEntry("row-repeat-0", "A-1")

        session.click("closed")
        session.loadSources()
        assertThat(asked).hasSize(2)
    }

    @Test
    fun `only the latest run of a source writes, and it answers the actions of the run it replaced`() {
        val session = session()
        session.render()
        session.click("reload")
        session.click("closed")
        session.loadSources()
        val (first, second) = asked.map { it.second }

        second.succeed(listOf(mapOf("id" to "new")))
        first.succeed(listOf(mapOf("id" to "old"), mapOf("id" to "older")))
        assertThat(texts(session)).containsEntry("row-repeat-0", "new").containsEntry("total", 1).containsEntry("loaded", "new")
            .doesNotContainKey("row-repeat-1")
    }

    @Test
    fun `a query that fails keeps the rows and tells the document`() {
        val session = session()
        session.setRows("orders", listOf(mapOf("id" to "A-1")))
        session.click("reload")
        asked.last().second.fail(HostFailure("offline"))
        assertThat(texts(session)).containsEntry("status", "error").containsEntry("row-repeat-0", "A-1").containsEntry("failed", "offline")

        session.click("reload")
        asked.last().second.succeed("no rows")
        assertThat(texts(session)).containsEntry("status", "error")
        assertThat(messages).hasSize(2)
    }

    @Test
    fun `an action does not change the document`() {
        val document = UidlParser.parse(
            """
            {"version": "1.0.0", "id": "d", "state": {"form": {"a": 1}, "rows": [{"n": 1}, {"n": 2}]},
             "root": {"id": "b", "type": "Button", "events": {"onClick": [
               {"setState": {"path": "form.a", "value": 9}}, {"setState": {"path": "rows.1.n", "value": 9}}]}}}
            """
        )
        val before = document.initialState.toString()
        val session = UidlDocumentSession(document)
        session.click("b")
        assertThat(document.initialState.toString()).isEqualTo(before)
        assertThat(session.actions.state["rows"]).isEqualTo(listOf(mapOf("n" to 1), mapOf("n" to 9)))
    }

    @Test
    fun `a list has a place for its items and one more`() {
        val dispatcher = ActionDispatcher(mutableMapOf("rows" to listOf(1, 2)), emptyMap())
        fun write(path: String) = dispatcher.execute(mapOf("setState" to mapOf("path" to path, "value" to 0)))

        write("rows.2")
        assertThat(dispatcher.state["rows"]).isEqualTo(listOf(1, 2, 0))
        for (path in listOf("rows.name", "rows.4", "rows.-1", "rows.01", "rows.9.x")) {
            assertThatThrownBy { write(path) }.describedAs(path)
                .isInstanceOf(UidlException::class.java)
                .extracting("code").isEqualTo(UidlErrorCodes.INVALID_STATE)
        }
        assertThat(dispatcher.state).isEqualTo(mapOf("rows" to listOf(1, 2, 0)))
    }
}
