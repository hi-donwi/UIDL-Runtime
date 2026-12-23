package dev.uidl.runtime.data

import dev.uidl.runtime.actions.HostFailure
import dev.uidl.runtime.binding.BindingResolver
import dev.uidl.runtime.evaluator.Missing

/**
 * The data sources of one document, on their two surfaces: `data.<name>`, which is [rows], and
 * `state.$data.<name>` (`state.md`).
 */
internal class DataSources(
    private val declared: Map<String, Any?>,
    private val state: MutableMap<String, Any?>,
    private val session: Map<String, Any?>
) {
    /** The rows the document shows, by the name of their source. */
    val rows: MutableMap<String, Any?> = mutableMapOf()

    /** The last query each source was asked with, and the number of that run. */
    private val runs = mutableMapOf<String, Pair<Int, Map<String, Any?>>>()

    init {
        // An array is there from the start. A `$query` has no rows until the host loads them, which
        // is an empty list and never a missing value.
        for ((name, source) in declared) {
            if (source is List<*>) {
                rows[name] = source
            } else if (isQuery(name)) {
                rows[name] = emptyList<Any?>()
                write(name, "status" to "idle", "rows" to emptyList<Any?>(), "total" to 0, "error" to null)
            }
        }
    }

    fun isQuery(name: String): Boolean = descriptor(name) != null

    fun queries(): List<String> = declared.keys.filter(::isQuery)

    /** Whether the query of the source [name] is not the one it was last asked with. */
    fun isChanged(name: String): Boolean = runs[name]?.second != query(name)

    /** Notes that a run of the source [name] starts, and gives its number and its query. */
    fun start(name: String): Pair<Int, Map<String, Any?>> {
        val run = (runs[name]?.first ?: 0) + 1 to query(name)
        runs[name] = run
        write(name, "status" to "loading")
        return run
    }

    /** Whether no newer run of the source [name] has replaced [run]. Only the latest one writes (ADR-0018). */
    fun isLatest(name: String, run: Int): Boolean = runs[name]?.first == run

    /** Takes the answer of the host to a query: a list of rows, or a map with `rows` and `total`. */
    fun receive(name: String, answer: Any?) {
        val received = if (answer is Map<*, *>) answer["rows"] else answer
        if (received !is List<*>) throw HostFailure("The answer of a query must hold a list of rows")
        show(name, received, if (answer is Map<*, *>) answer["total"] as? Number else received.size)
    }

    fun show(name: String, received: List<*>, total: Number?) {
        rows[name] = received
        write(name, "status" to "success", "rows" to received, "total" to total, "error" to null)
    }

    /** The rows stay the previous ones (`queries.md`). */
    fun fail(name: String, code: String?, message: String) {
        write(name, "status" to "error", "error" to mapOf("code" to (code ?: "server"), "message" to message))
    }

    private fun descriptor(name: String): Map<*, *>? {
        if (BindingResolver.isReservedSegment(name)) return null
        return (declared[name] as? Map<*, *>)?.get("\$query") as? Map<*, *>
    }

    private fun write(name: String, vararg fields: Pair<String, Any?>) {
        val envelopes = (state["\$data"] as? Map<*, *>).orEmpty()
        val envelope = (envelopes[name] as? Map<*, *>).orEmpty()
        state["\$data"] = envelopes + (name to envelope + fields)
    }

    @Suppress("UNCHECKED_CAST")
    private fun query(name: String): Map<String, Any?> = (resolved(descriptor(name)) as? Map<String, Any?>).orEmpty()

    /**
     * [value] with its bindings to `state` and `session` resolved. A data source belongs to the
     * document and not to a node, so it reads no other scope.
     */
    private fun resolved(value: Any?): Any? = when (value) {
        is Map<*, *> -> when (val path = value["\$bind"].takeIf { value.size == 1 }) {
            is String -> BindingResolver.find(path, mapOf("state" to state, "session" to session))
            else -> value.entries
                .associate { (key, item) -> key.toString() to resolved(item) }
                .filterValues { it !== Missing }
        }
        is List<*> -> value.map { item -> resolved(item).takeUnless { it === Missing } }
        else -> value
    }
}
