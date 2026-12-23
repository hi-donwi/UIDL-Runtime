package dev.uidl.runtime.actions

/** Something only the host can do. The runtime reaches no network and no file by itself. */
sealed interface HostRequest {
    /** A business write. */
    data class Mutate(
        /** `create`, `update`, `delete` or `transition`. */
        val operation: String,
        val collection: String,
        /** The record, a string or a number. Only `create` can do without one. */
        val id: Any? = null,
        val payload: Map<String, Any?>? = null,
        /** The name of the transition. */
        val transition: String? = null,
        /** The version of the record the person saw, to refuse a write over a newer one. */
        val version: Number? = null
    ) : HostRequest

    /** A command of the host. */
    data class Command(val name: String, val payload: Map<String, Any?>? = null) : HostRequest

    /** A file for the person. The host decides which addresses and names it accepts. */
    data class Download(val url: String, val filename: String? = null) : HostRequest

    /**
     * The rows of the data source [target]. [query] has its bindings resolved: `collection`,
     * `filters`, `sort`, `page` and the rest of `queries.md`. The answer is a list of rows, or a map
     * with `rows` and `total`.
     */
    data class Query(val target: String, val query: Map<String, Any?>) : HostRequest

    /**
     * An HTTP call that sends and receives JSON, to a host name of [ActionDispatcher.apiHosts].
     * The one that makes the call must not follow a redirect to another host, and must bound the
     * time and the size of the answer.
     */
    data class Api(val url: String, val method: String, val body: Map<String, Any?>? = null) : HostRequest

    /** The request with the field names of the other runtimes, as an `onError` reads it. */
    fun toMap(): Map<String, Any?> {
        val fields = when (this) {
            is Mutate -> mapOf(
                "operation" to operation, "collection" to collection, "id" to id,
                "payload" to payload, "transition" to transition, "version" to version
            )
            is Command -> mapOf("name" to name, "payload" to payload)
            is Download -> mapOf("url" to url, "filename" to filename)
            is Query -> mapOf("target" to target, "query" to query)
            is Api -> mapOf("url" to url, "method" to method, "body" to body)
        }
        return fields.filterValues { it != null }
    }
}

/**
 * Does what a document asks for. It may answer at once or later, with any library for background
 * work or none. What it throws before it answers is a failure of the request.
 */
fun interface HostRequestHandler {
    fun handle(request: HostRequest, reply: HostReply)
}

/**
 * The answer to one request. Give it on the thread that shows the document, because it writes to the
 * state and runs `onSuccess` or `onError`. Only the first answer counts.
 */
class HostReply internal constructor(private val settle: (Result<Any?>) -> Unit) {
    var isAnswered: Boolean = false
        private set

    fun succeed(data: Any? = null) = answer(Result.success(data))

    /** A [HostFailure] also gives its code and its fields to the document. */
    fun fail(error: Throwable) = answer(Result.failure(error))

    private fun answer(result: Result<Any?>) {
        if (isAnswered) return
        isAnswered = true
        settle(result)
    }
}

/** Why the host did not do what it was asked. [message] is shown to the person. */
class HostFailure(
    override val message: String,
    /** A code the document can branch on, such as `conflict`. */
    val code: String? = null,
    /** What is wrong with each field of the payload, by its name. */
    val fields: Map<String, String> = emptyMap(),
    cause: Throwable? = null
) : RuntimeException(message, cause)
