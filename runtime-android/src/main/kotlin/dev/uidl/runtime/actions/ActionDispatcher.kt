package dev.uidl.runtime.actions

import dev.uidl.runtime.binding.BindingResolver
import dev.uidl.runtime.data.DataSources
import dev.uidl.runtime.evaluator.ExpressionEvaluator
import dev.uidl.runtime.evaluator.Missing
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException

typealias NavigationHandler = (route: String, params: Map<String, Any?>?) -> Unit
typealias SnackbarHandler = (message: String) -> Unit
typealias DialogHandler = (title: String, content: String) -> Unit
typealias ValidateHandler = (fields: List<String>) -> Unit

/** Receives the `mutation` and `payload` this runtime read before. The specification's `mutate` goes to [HostRequestHandler]. */
typealias MutationHandler = (mutation: String, payload: Map<String, Any?>) -> Any?
typealias CommandHandler = (command: String, params: Map<String, Any?>) -> Any?
typealias DownloadHandler = (url: String, filename: String?) -> Unit

/**
 * Runs the actions of `spec/semantics/actions.md`.
 *
 * What only the host can do (`mutate`, `command`, `download`, `query`, `api`) goes to [onRequest] and
 * is refused without it. [onCommand] and [onDownload] take a command and a download when there is no
 * [onRequest], and answer at once. A sequence does not wait for an answer: `onSuccess` and `onError`
 * run when it comes.
 *
 * A failure of a request is written to the paths the action names and shown through [onSnackbar].
 * One that has no such path, no `onError` and no [onSnackbar] is thrown, so it is never silent.
 */
class ActionDispatcher(
    val state: MutableMap<String, Any?>,
    val scope: Map<String, Any?>,
    var onNavigate: NavigationHandler? = null,
    var onSnackbar: SnackbarHandler? = null,
    var onMutate: MutationHandler? = null,
    var onCommand: CommandHandler? = null,
    var onDownload: DownloadHandler? = null,
    var onStateChanged: (() -> Unit)? = null,
    var onRequest: HostRequestHandler? = null,
    var onDialog: DialogHandler? = null,
    var onValidate: ValidateHandler? = null,
    /**
     * Told about an action that fails after the answer to a request, such as an `onSuccess` of an
     * unknown kind. Without it the failure is thrown where the host gives the answer.
     */
    var onActionError: ((UidlException) -> Unit)? = null,
    /** The host names an `api` action may reach: exact ones, and `*.example.com`. None by default. */
    var apiHosts: Set<String> = emptySet(),
    /** What stands before the address of an `api` action that names no host, such as `/v1/orders`. */
    var apiOrigin: String? = null
) {
    /** The data sources of the document, for its `query` actions. */
    internal var sources: DataSources? = null

    /** The `query` actions that wait for the rows of a source. Those of a replaced run wait for the next. */
    private val waiting = mutableMapOf<String, MutableList<Map<String, Any?>>>()

    companion object {
        val knownActionKinds: Set<String> = setOf(
            "sequence",
            "if",
            "setState",
            "navigate",
            "api",
            "mutate",
            "command",
            "download",
            "query",
            "showSnackbar",
            "showDialog",
            "validate"
        )

        /**
         * The keys that make the value of a `setState` an expression. The specification has the first
         * two; documents for earlier versions of this runtime also write one without its `$expr`.
         */
        private val EXPRESSION_KEYS = listOf("\$bind", "\$expr", "op", "literal")

        /** The fields through which a request names a state path that it writes. */
        private val PATH_FIELDS = mapOf(
            "mutate" to listOf("resultPath", "statusPath", "errorPath", "fieldErrorsPath"),
            "command" to listOf("resultPath", "statusPath", "errorPath"),
            "download" to listOf("resultPath", "statusPath", "errorPath"),
            "api" to listOf("dataSource")
        )

        fun isReservedDataEnvelopePath(path: String): Boolean {
            val inState = path.removePrefix("state.")
            return inState == "\$data" || inState.startsWith("\$data.")
        }

        /**
         * The path below the state that [path], held by the action in [field], names. It may start
         * with its scope, as a binding does: `state.form.status` and `form.status` are one place
         * (ADR-0028). A path that a document may not write is refused with `INVALID_STATE`.
         */
        private fun writablePath(field: String, path: Any?): String {
            val inState = (path as? String)?.removePrefix("state.").orEmpty()
            val refusal = when {
                inState.isEmpty() -> "$field must be a non-empty state path."
                isReservedDataEnvelopePath(inState) ->
                    "$field \"$path\" targets the reserved \$data envelope. Documents may read state.\$data.* but must not write it."
                inState.split('.').any(BindingResolver::isReservedSegment) ->
                    "$field \"$path\" names a reserved path segment."
                else -> return inState
            }
            throw UidlException(code = UidlErrorCodes.INVALID_STATE, message = refusal)
        }
    }

    fun execute(action: Any?, eventPayload: Any? = null) {
        if (action == null) return

        if (action is List<*>) {
            for (step in action) execute(step, eventPayload)
            return
        }

        if (action !is Map<*, *>) {
            throw UidlException(
                code = UidlErrorCodes.UNKNOWN_ACTION,
                message = "Action must be a map or list of maps"
            )
        }

        val kind = action.keys.firstOrNull { it in knownActionKinds } as String?
            ?: throw UidlException(
                code = UidlErrorCodes.UNKNOWN_ACTION,
                message = "Unrecognized action payload: ${action.keys}"
            )

        @Suppress("UNCHECKED_CAST")
        when (val held = action[kind]) {
            is Map<*, *> -> run(kind, held as Map<String, Any?>, eventPayload)
            is List<*> -> if (kind == "sequence") execute(held, eventPayload)
            // The short forms this runtime also reads.
            is String -> when (kind) {
                "navigate" -> onNavigate?.invoke(held, null)
                "showSnackbar" -> onSnackbar?.invoke(held)
            }
        }
    }

    private fun run(kind: String, config: Map<String, Any?>, event: Any?) {
        val scope = if (event == null) scope else scope + ("event" to event)
        val fields = ActionFields(kind, config, scope)
        when (kind) {
            "if" -> {
                val isMet = ExpressionEvaluator.evaluateCondition(config["condition"], scope)
                execute(config[if (isMet) "then" else "else"], event)
            }

            "setState" -> {
                val path = writablePath("setState.path", config["path"])
                write(path, valueToWrite(config["value"], event, scope))
                onStateChanged?.invoke()
            }

            "navigate" -> navigate(fields.value("route"), config["params"])
            "showSnackbar" -> onSnackbar?.invoke(config["message"]?.toString().orEmpty())
            "showDialog" -> showDialog(config["title"]?.toString().orEmpty(), config["content"]?.toString().orEmpty())
            "validate" -> onValidate?.invoke((config["fields"] as? List<*>).orEmpty().filterIsInstance<String>())
            "mutate" -> if ("mutation" in config && "operation" !in config) {
                mutateByName(config, fields)
            } else {
                request(kind, config, onRequest, fields::mutate)
            }

            "command" -> request(kind, config, onRequest ?: onCommand?.let(::answerCommand), fields::command)
            "download" -> request(kind, config, onRequest ?: onDownload?.let(::answerDownload), fields::download)
            "api" -> request(kind, config, onRequest) { fields.api(apiHosts, apiOrigin) }
            "query" -> query(config, fields)
        }
    }

    private fun valueToWrite(value: Any?, event: Any?, scope: Map<String, Any?>): Any? = when {
        // `value: null` means what the event produced (actions.md).
        value == null -> event
        value is Map<*, *> && EXPRESSION_KEYS.any(value::containsKey) -> ExpressionEvaluator.evaluate(value, scope)
        // Any other map or list is the document's own data.
        else -> value
    }

    /** The route is a string or `{"name": ..., "params": ...}`, and either may be bound. */
    private fun navigate(route: Any?, params: Any?) {
        val name = if (route is Map<*, *>) route["name"] else route
        val given = (route as? Map<*, *>)?.get("params") ?: params
        @Suppress("UNCHECKED_CAST")
        if (name is String && name.isNotEmpty()) onNavigate?.invoke(name, given as? Map<String, Any?>)
    }

    private fun showDialog(title: String, content: String) {
        onDialog?.invoke(title, content) ?: onSnackbar?.invoke(content)
    }

    private fun answerCommand(handler: CommandHandler) = HostRequestHandler { request, reply ->
        val command = request as HostRequest.Command
        reply.succeed(handler(command.name, command.payload.orEmpty()))
    }

    private fun answerDownload(handler: DownloadHandler) = HostRequestHandler { request, reply ->
        val download = request as HostRequest.Download
        handler(download.url, download.filename)
        reply.succeed()
    }

    /** The `mutation` and `payload` this runtime read before. */
    private fun mutateByName(config: Map<String, Any?>, fields: ActionFields) {
        val handler = onMutate?.let { mutate ->
            HostRequestHandler { request, reply ->
                val command = request as HostRequest.Command
                reply.succeed(mutate(command.name, command.payload.orEmpty()))
            }
        }
        request("mutate", config, handler) {
            HostRequest.Command(fields.requiredText("mutation"), fields.map("payload"))
        }
    }

    /**
     * Runs a request of the host: its status while it runs, its result or its failure when it is
     * answered, and then `onSuccess` or `onError`. Every path is checked before anything is written
     * or the host is called (mutations.md, rule 6).
     */
    private fun request(
        kind: String,
        config: Map<String, Any?>,
        handler: HostRequestHandler?,
        build: () -> HostRequest
    ) {
        val paths = PATH_FIELDS.getValue(kind)
            .filterNot { config[it] == null || config[it] == "" }
            .associateWith { writablePath("$kind.$it", config[it]) }

        fun report(status: String, error: String?, fieldErrors: Map<String, String>) {
            paths["statusPath"]?.let { write(it, status) }
            paths["errorPath"]?.let { write(it, error) }
            paths["fieldErrorsPath"]?.let { write(it, fieldErrors) }
        }

        report("loading", null, emptyMap())
        onStateChanged?.invoke()

        ask(handler, kind, build) { request, result ->
            val error = result.exceptionOrNull()
            afterAnswer {
                val fieldErrors = (error as? HostFailure)?.fields.orEmpty()
                report(if (error == null) "success" else "error", error?.let(::messageOf), fieldErrors)
                if (error == null) (paths["resultPath"] ?: paths["dataSource"])?.let { write(it, result.getOrNull()) }
            }
            onStateChanged?.invoke()
            // The specification has no action that follows an `api`.
            val next = if (kind == "api") emptyMap() else config
            if (error == null) {
                followUp(next["onSuccess"], result.getOrNull())
            } else {
                val about = request?.let { mapOf("request" to it.toMap()) }.orEmpty()
                val isShown = "statusPath" in paths || "errorPath" in paths
                tellFailure(error, about, next["onError"], isShown)
            }
        }
    }

    /** Runs the `$query` source the action names again. Its rows go to `state.$data.<target>` and `data.<target>`. */
    private fun query(config: Map<String, Any?>, fields: ActionFields) {
        val target = fields.value("target")
        val reason = when {
            target !is String || target.isEmpty() -> "\"query\" needs the name of a data source as its target"
            sources?.isQuery(target) != true -> "\"query\" target \"$target\" is not a \$query data source of the document"
            onRequest == null -> refusal("query")
            else -> {
                waiting.getOrPut(target) { mutableListOf() } += config
                return load(target)
            }
        }
        tellFailure(HostFailure(reason), mapOf("target" to target), config["onError"], isShown = false)
    }

    /** Asks the host for the rows of every source whose query is not the one it was last asked with. */
    internal fun loadChangedSources() {
        val sources = sources ?: return
        // A host that answers at once may come back here while the first source is loading.
        for (name in sources.queries()) if (onRequest != null && sources.isChanged(name)) load(name)
    }

    private fun load(name: String) {
        val sources = sources ?: return
        val (run, query) = sources.start(name)
        onStateChanged?.invoke()
        ask(onRequest, "query", { HostRequest.Query(name, query) }) { _, result ->
            if (!sources.isLatest(name, run)) return@ask
            val error = result.mapCatching { sources.receive(name, it) }.exceptionOrNull()
            if (error != null) sources.fail(name, (error as? HostFailure)?.code, messageOf(error))
            onStateChanged?.invoke()

            val actions = waiting.remove(name).orEmpty()
            for (config in actions) {
                if (error == null) {
                    followUp(config["onSuccess"], sources.rows[name])
                } else {
                    // The envelope of the source tells the failure, so a document can show it.
                    tellFailure(error, mapOf("target" to name), config["onError"], isShown = true)
                }
            }
        }
    }

    /**
     * Gives the request to [handler], and its answer to [settle]. What the handler throws before it
     * answers is a failure; what it throws after is its own.
     */
    private fun ask(
        handler: HostRequestHandler?,
        kind: String,
        build: () -> HostRequest,
        settle: (HostRequest?, Result<Any?>) -> Unit
    ) {
        var request: HostRequest? = null
        val reply = HostReply { settle(request, it) }
        try {
            request = build()
            if (handler == null) throw HostFailure(refusal(kind))
            handler.handle(request, reply)
        } catch (error: Exception) {
            if (reply.isAnswered) throw error
            reply.fail(error)
        }
    }

    private fun tellFailure(error: Throwable, about: Map<String, Any?>, onError: Any?, isShown: Boolean) {
        val message = messageOf(error)
        val failure = error as? HostFailure
        onSnackbar?.invoke(message)
        if (onError != null) {
            val event = mapOf("success" to false) + about + mapOf("error" to message) +
                listOfNotNull(
                    failure?.code?.let { "code" to it },
                    failure?.fields?.takeIf { it.isNotEmpty() }?.let { "fields" to it }
                )
            followUp(onError, event)
        } else if (onSnackbar == null && !isShown) {
            throw UidlException(UidlErrorCodes.RUNTIME, message, error)
        }
    }

    /** Runs an action that follows an answer. Its failure is its own and does not change the answer. */
    private fun followUp(action: Any?, event: Any?) = afterAnswer { execute(action, event) }

    private fun afterAnswer(block: () -> Unit) {
        try {
            block()
        } catch (error: UidlException) {
            onActionError?.invoke(error) ?: throw error
        }
    }

    private fun refusal(kind: String) = "\"$kind\" actions are refused without a handler of the host"

    private fun messageOf(error: Throwable): String = error.message ?: error.javaClass.simpleName

    private fun write(path: String, value: Any?) = BindingResolver.setByPath(state, path, value)
}
