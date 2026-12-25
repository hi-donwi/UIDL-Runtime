package dev.uidl.runtime.binding

import dev.uidl.runtime.evaluator.Missing
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException

object BindingResolver {
    /**
     * `param` leads to a value only in the content of a definition, which an instance gets with its
     * arguments in place (ADR-0029).
     */
    val renderScopePrefixes: List<String> = listOf("local", "state", "session", "route", "data", "event", "param")
    private val bindPrefixPattern: Regex = Regex("^(local|state|session|route|data|event|param)(\\..+)?$")
    private val templatePattern: Regex = Regex("\\$\\{([^}]+)\\}")

    fun isBindPath(path: String): Boolean {
        return bindPrefixPattern.matches(path)
    }

    /** The value at [path] below [obj], or `null` where the path leads to nothing. */
    fun getByPath(obj: Any?, path: String): Any? {
        if (path.isEmpty()) return obj
        return below(obj, path).takeUnless { it === Missing }
    }

    /** Whether [key] names a member of a host language's object and no key of the model (ADR-0013). */
    fun isReservedSegment(key: String): Boolean {
        return key == "__proto__" || key == "constructor" || key == "prototype"
    }

    private fun below(value: Any?, path: String): Any? {
        var current = value
        for (key in path.split('.')) {
            if (isReservedSegment(key)) return Missing
            current = child(current, key)
            if (current === Missing) return Missing
        }
        return current
    }

    /** What [value] holds under [key]: an object by its key, and a list by a position such as `0`. */
    internal fun child(value: Any?, key: String): Any? {
        return when (value) {
            is Map<*, *> -> if (value.containsKey(key)) value[key] else Missing
            is List<*> -> {
                // Only the way JSON writes a number names a position: `1`, and not `01` or `+1`.
                val index = key.toIntOrNull()
                if (index != null && index in value.indices && index.toString() == key) value[index] else Missing
            }
            else -> Missing
        }
    }

    /**
     * Writes [value] into [obj] at [path]. The objects and the lists on the way are copied and never
     * written to, so a document keeps the state it was written with (ADR-0016). A list has a place for
     * each of its items and for one after the last; any other key in a list is refused with
     * `INVALID_STATE`, before anything is written.
     */
    fun setByPath(obj: MutableMap<String, Any?>, path: String, value: Any?) {
        val keys = path.split('.')
        val containers = mutableListOf<Any?>()
        var under: Any? = obj[keys.first()]
        for (key in keys.drop(1)) {
            val next = child(under, key)
            if (under is List<*> && next === Missing && key != under.size.toString()) {
                throw UidlException(
                    code = UidlErrorCodes.INVALID_STATE,
                    message = "State path \"$path\" is refused: a list of ${under.size} items has no place \"$key\"."
                )
            }
            containers.add(under)
            under = next
        }
        var written = value
        for (index in containers.indices.reversed()) {
            written = withEntry(containers[index], keys[index + 1], written)
        }
        obj[keys.first()] = written
    }

    /** A copy of [container] that holds [value] under [key]. What is no container becomes an object. */
    private fun withEntry(container: Any?, key: String, value: Any?): Any? {
        if (container !is List<*>) return (container as? Map<*, *>).orEmpty() + (key to value)
        val position = key.toInt()
        return if (position == container.size) container + value else container.toMutableList().also { it[position] = value }
    }

    /**
     * The value of a binding path such as `state.user.name`, or `null` for a path that leads to
     * nothing and for one that starts with no scope (`spec/semantics/bindings.md`). `event` is in
     * the scope only while an action runs.
     */
    fun resolvePath(path: String, scope: Map<String, Any?>): Any? {
        return find(path, scope).takeUnless { it === Missing }
    }

    /** As [resolvePath], with [Missing] for a path that leads to nothing. */
    internal fun find(path: String, scope: Map<String, Any?>): Any? {
        if (path == "event") return child(scope, path)
        val dot = path.indexOf('.')
        if (dot < 0) return Missing
        val prefix = path.substring(0, dot)
        if (prefix !in renderScopePrefixes) return Missing
        return below(child(scope, prefix), path.substring(dot + 1))
    }

    @Suppress("UNCHECKED_CAST")
    fun resolveBinding(value: Any?, scope: Map<String, Any?>): Any? {
        if (value is Map<*, *>) {
            val bindPath = value["\$bind"]
            if (bindPath is String) {
                return resolvePath(bindPath, scope)
            }
        }
        return value
    }

    fun resolveTemplate(template: String, scope: Map<String, Any?>): String {
        return templatePattern.replace(template) { matchResult ->
            val expr = matchResult.groupValues[1].trim()
            val resolved = resolvePath(expr, scope)
            resolved?.toString() ?: ""
        }
    }
}
