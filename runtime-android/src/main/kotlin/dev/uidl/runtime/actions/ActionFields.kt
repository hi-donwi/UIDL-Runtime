package dev.uidl.runtime.actions

import dev.uidl.runtime.evaluator.ExpressionEvaluator
import dev.uidl.runtime.evaluator.Missing

/** Reads the fields of the action [kind], with every `$bind` and `$expr` in them resolved against [scope]. */
internal class ActionFields(
    private val kind: String,
    private val config: Map<String, Any?>,
    private val scope: Map<String, Any?>
) {
    fun mutate(): HostRequest.Mutate {
        val operation = config["operation"]
        if (operation !is String || operation !in OPERATIONS) wrong("operation", "one of ${OPERATIONS.joinToString()}")
        val request = HostRequest.Mutate(
            operation = operation,
            collection = requiredText("collection"),
            id = id(),
            payload = map("payload"),
            transition = text("transition"),
            version = number("version")
        )
        if (operation != "create" && request.id == null) throw HostFailure("\"mutate.$operation\" requires an id")
        if (operation == "transition" && request.transition == null) {
            throw HostFailure("\"mutate.transition\" requires the name of a transition")
        }
        return request
    }

    /** `command` and `params` are the names this runtime read before. */
    fun command() = HostRequest.Command(
        name = requiredText(if ("name" in config) "name" else "command", "name"),
        payload = map(if ("payload" in config) "payload" else "params")
    )

    fun download() = HostRequest.Download(url = requiredText("url"), filename = text("filename"))

    fun api(hosts: Set<String>, origin: String?): HostRequest.Api {
        val given = requiredText("url")
        // `//example.com` names a host, so it is no path of the origin.
        val isPath = given.startsWith('/') && !given.startsWith("//")
        val url = if (isPath && origin != null) origin.trimEnd('/') + given else given
        ApiHosts.check(url, hosts)
        val method = config["method"] ?: "GET"
        if (method !is String || method !in METHODS) wrong("method", "one of ${METHODS.joinToString()}")
        return HostRequest.Api(url, method, map("body"))
    }

    /** The value under [key], or `null` when there is none. */
    fun value(key: String): Any? = resolved(config[key], scope).takeUnless { it === Missing }

    fun requiredText(key: String, name: String = key): String = text(key) ?: wrong(name, "a non-empty string")

    fun map(key: String): Map<String, Any?>? {
        val value = value(key) ?: return null
        @Suppress("UNCHECKED_CAST")
        return value as? Map<String, Any?> ?: wrong(key, "an object")
    }

    private fun text(key: String): String? {
        val value = value(key) ?: return null
        return (value as? String)?.takeIf(String::isNotEmpty) ?: wrong(key, "a non-empty string")
    }

    private fun number(key: String): Number? {
        val value = value(key) ?: return null
        return (value as? Number)?.takeIf { it.toDouble().isFinite() } ?: wrong(key, "a finite number")
    }

    private fun id(): Any? {
        val value = value("id") ?: return null
        val isId = (value is String && value.isNotEmpty()) || (value is Number && value.toDouble().isFinite())
        return if (isId) value else wrong("id", "a non-empty string or a finite number")
    }

    private fun wrong(key: String, expected: String): Nothing =
        throw HostFailure("\"$kind.$key\" must resolve to $expected")

    companion object {
        private val OPERATIONS = listOf("create", "update", "delete", "transition")
        private val METHODS = listOf("GET", "POST", "PUT", "DELETE")

        /**
         * [value] with every `$bind` and `$expr` in it resolved. A key whose value leads to nothing is
         * left out, so a host does not take it for a `null` to write.
         */
        fun resolved(value: Any?, scope: Map<String, Any?>): Any? = when {
            value is Map<*, *> && ("\$bind" in value || "\$expr" in value) -> ExpressionEvaluator.resolve(value, scope)
            value is Map<*, *> -> value.entries
                .associate { (key, item) -> key.toString() to resolved(item, scope) }
                .filterValues { it !== Missing }
            value is List<*> -> value.map { item -> resolved(item, scope).takeUnless { it === Missing } }
            else -> value
        }
    }
}
