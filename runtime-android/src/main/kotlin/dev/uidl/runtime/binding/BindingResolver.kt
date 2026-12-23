package dev.uidl.runtime.binding

import dev.uidl.runtime.evaluator.Missing

object BindingResolver {
    val renderScopePrefixes: List<String> = listOf("local", "state", "session", "route", "data", "event")
    private val bindPrefixPattern: Regex = Regex("^(local|state|session|route|data|event)(\\..+)?$")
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

    @Suppress("UNCHECKED_CAST")
    fun setByPath(obj: MutableMap<String, Any?>, path: String, value: Any?) {
        val keys = path.split('.').toMutableList()
        if (keys.isEmpty()) return

        val lastKey = keys.removeAt(keys.size - 1)
        var current: MutableMap<String, Any?> = obj

        for (key in keys) {
            val next = current[key]
            if (next !is MutableMap<*, *>) {
                val newMap = mutableMapOf<String, Any?>()
                current[key] = newMap
                current = newMap
            } else {
                current = next as MutableMap<String, Any?>
            }
        }
        current[lastKey] = value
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
