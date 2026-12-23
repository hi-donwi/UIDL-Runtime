package dev.uidl.runtime.data

import dev.uidl.runtime.model.UidlDocument

/** The two surfaces of a data source: `data.<name>` and `state.$data.<name>` (`state.md`). */
internal object DataSources {
    /**
     * The rows [document] starts with. An array is there from the start. A `$query` has no rows
     * until the host loads them, which is an empty list and never a missing value.
     */
    fun initial(document: UidlDocument, state: MutableMap<String, Any?>): MutableMap<String, Any?> {
        val data = mutableMapOf<String, Any?>()
        for ((name, source) in document.dataSources) {
            if (source is List<*>) {
                data[name] = source
            } else if (source is Map<*, *> && source.containsKey("\$query")) {
                data[name] = emptyList<Any?>()
                write(state, name, "idle", emptyList<Any?>())
            }
        }
        return data
    }

    /** Notes in the envelope that the source [name] now has [rows]. */
    fun note(state: MutableMap<String, Any?>, name: String, rows: List<*>) = write(state, name, "success", rows)

    private fun write(state: MutableMap<String, Any?>, name: String, status: String, rows: List<*>) {
        val envelopes = (state["\$data"] as? Map<*, *>).orEmpty()
        val envelope = mapOf("status" to status, "rows" to rows, "total" to rows.size, "error" to null)
        state["\$data"] = envelopes + (name to envelope)
    }
}
