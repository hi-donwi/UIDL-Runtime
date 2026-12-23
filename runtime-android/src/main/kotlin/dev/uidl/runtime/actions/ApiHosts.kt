package dev.uidl.runtime.actions

/** Which host names an `api` action may reach: exact ones, and `*.example.com` for a name and every name below it. */
internal object ApiHosts {
    // It reads only the plain form of an address. Two programs can read an unusual one, with a user
    // name, a backslash or a space in it, as two different hosts, so such an address is refused.
    private val PLAIN_ADDRESS = Regex("([a-z][a-z0-9+.-]*)://([a-z0-9.-]+)(?::([0-9]+))?(?:[/?#].*)?", RegexOption.IGNORE_CASE)

    fun check(url: String, hosts: Set<String>) {
        val host = hostOf(url)
        if (hosts.isEmpty()) throw HostFailure("\"api\" actions are off: the host allows no host name")
        if (hosts.none { allows(it, host) }) throw HostFailure("API host \"$host\" is not one the host allows")
    }

    /** The host name of [url] in lower case, with its port when that is not the usual one. */
    fun hostOf(url: String): String {
        val isPlain = url.none { it == '\\' || it.isWhitespace() || it.isISOControl() }
        val match = if (isPlain) PLAIN_ADDRESS.matchEntire(url) else null
        val (scheme, name, port) = match?.destructured ?: throw HostFailure("Invalid API URL: $url")
        val usualPort = when (scheme.lowercase()) {
            "http" -> "80"
            "https" -> "443"
            else -> throw HostFailure("Unsupported API URL scheme: ${scheme.lowercase()}")
        }
        return if (port.isEmpty() || port == usualPort) name.lowercase() else "${name.lowercase()}:$port"
    }

    fun allows(entry: String, host: String): Boolean {
        val allowed = entry.lowercase()
        if (!allowed.startsWith("*.")) return host == allowed
        val domain = allowed.substring(2)
        return domain.isNotEmpty() && (host == domain || host.endsWith(".$domain"))
    }
}
