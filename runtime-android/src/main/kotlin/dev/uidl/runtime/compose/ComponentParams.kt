package dev.uidl.runtime.compose

import dev.uidl.runtime.binding.BindingResolver
import dev.uidl.runtime.evaluator.ExpressionEvaluator
import dev.uidl.runtime.model.UidlNode
import dev.uidl.runtime.model.UidlRepeat
import dev.uidl.runtime.model.UidlVisibility
import dev.uidl.runtime.spec.Constants
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException

/**
 * The parameters of a component (`docs/adr/0029-a-component-takes-parameters.md`). A definition
 * declares them, an instance gives their arguments, and the content of the definition reads them
 * as `param.<name>`.
 *
 * An instance gets a copy of the definition in which every parameter is replaced by its argument,
 * so the rest of the renderer knows nothing of parameters, and a node that was given to another
 * instance keeps the arguments of the place where it was written.
 */
internal object ComponentParams {
    /**
     * The content of [definition] for [instance]: the choices of its variants merged into the nodes
     * they name, and every parameter replaced by its argument. The arguments are read as props are,
     * in the [scope] the instance stands in.
     */
    fun contentFor(
        definition: UidlNode,
        instance: UidlNode,
        scope: Map<String, Any?>,
        definitions: (String) -> UidlNode?,
        budget: CopyBudget
    ): UidlNode {
        val declared = definition.params ?: return definition
        val arguments = mutableMapOf<String, Argument>()
        for ((name, parameter) in declared) {
            if (parameter !is Map<*, *>) continue
            val given = instance.args?.get(name)
            val default = parameter["default"]
            val argument = if (parameter["type"] == "action") actionsOf(given ?: default, budget) else valueOf(given, default, scope)
            if (argument != null) arguments[name] = argument
        }
        return Binder(arguments, patchesOf(definition.variants, arguments), definitions, budget).node(definition)
    }

    /** The document writes the actions of a component. A value from the state never becomes one. */
    private fun actionsOf(value: Any?, budget: CopyBudget): Argument? {
        if ((value !is Map<*, *> && value !is List<*>) || isResolvable(value)) return null
        val actions = actionList(value)
        return Argument.Actions(actions, budget.weigh(actions))
    }

    private fun valueOf(given: Any?, default: Any?, scope: Map<String, Any?>): Argument? {
        val isWritten = !isResolvable(given)
        val value = if (isWritten) given else NodeRules.valueOf(given, scope)
        if (value != null) return Argument.Value(value, isWritten)
        return default?.let { Argument.Value(it, isWritten = true) }
    }

    /** What the variants of a definition change for these arguments, by the id of the node. */
    private fun patchesOf(variants: Map<String, Any?>?, arguments: Map<String, Argument>): Map<String, List<Map<*, *>>> {
        val patches = mutableMapOf<String, MutableList<Map<*, *>>>()
        for ((name, choices) in variants.orEmpty()) {
            val value = (arguments[name] as? Argument.Value)?.value
            if (value !is String && value !is Boolean) continue
            val choice = (choices as? Map<*, *>)?.get(value.toString()) as? Map<*, *> ?: continue
            for ((id, patch) in choice) if (patch is Map<*, *>) patches.getOrPut(id.toString()) { mutableListOf() } += patch
        }
        return patches
    }
}

/**
 * What the actions of one pass may still be copied to. An instance can give the actions it was
 * given twice, so a small document could make them very many.
 */
internal class CopyBudget {
    private var left = MAX_VALUES

    fun take(size: Int) {
        left -= size
        if (left < 0) throw tooLarge("are more than $MAX_VALUES values")
    }

    /** Takes the JSON values that [actions] are, and gives how many they are. */
    fun weigh(actions: List<*>): Int {
        val before = left
        fun weigh(value: Any?, depth: Int) {
            take(1)
            checkDepth(depth)
            when (value) {
                is Map<*, *> -> value.values.forEach { weigh(it, depth + 1) }
                is List<*> -> value.forEach { weigh(it, depth + 1) }
            }
        }
        actions.forEach { weigh(it, 1) }
        return before - left
    }

    companion object {
        private const val MAX_VALUES = 1_000_000

        /** How deep the JSON of an action may be nested. */
        private const val MAX_DEPTH = 512

        fun checkDepth(depth: Int) {
            if (depth > MAX_DEPTH) throw tooLarge("are nested deeper than $MAX_DEPTH levels")
        }

        private fun tooLarge(problem: String) =
            UidlException(UidlErrorCodes.RENDER, "The actions that components are given $problem.")
    }
}

/** What an instance gave for a parameter. */
private sealed interface Argument {
    /**
     * What the document wrote stands where the parameter is read, as if it had been written there.
     * What was computed is data, and is never read as a binding, an expression or an action.
     */
    class Value(val value: Any, val isWritten: Boolean) : Argument

    /** The actions, and how many JSON values they are. */
    class Actions(val actions: List<*>, val size: Int) : Argument
}

/** Whether a value is worked out when it is read, as a prop is: a `$bind` or an `$expr`. */
private fun isResolvable(value: Any?): Boolean = value is Map<*, *> && ("\$bind" in value || "\$expr" in value)

private fun isParamPath(path: Any?): Boolean = path is String && path.startsWith("param.")

/** The path of a value that is a reference to a parameter, such as `param.title`. */
private fun paramPathOf(value: Any?): String? = ((value as? Map<*, *>)?.get("\$bind") as? String)?.takeIf(::isParamPath)

private fun actionList(actions: Any?): List<*> = actions as? List<*> ?: listOf(actions)

private fun literal(value: Any?): Map<String, Any?> = mapOf("\$expr" to mapOf("literal" to value))

/** [entries] with what [map] gives for each value. An entry that gets `null` is left out, unless it was `null` before. */
private inline fun mapped(entries: Map<*, *>, map: (key: String, value: Any?) -> Any?): Map<String, Any?> {
    val result = LinkedHashMap<String, Any?>()
    for ((key, value) in entries) {
        val next = map(key.toString(), value)
        if (next != null || value == null) result[key.toString()] = next
    }
    return result
}

/** Writes the arguments of one instance into the nodes of its definition. */
private class Binder(
    private val arguments: Map<String, Argument>,
    private val patches: Map<String, List<Map<*, *>>>,
    private val definitions: (String) -> UidlNode?,
    private val budget: CopyBudget
) {
    private val scope: Map<String, Any?> = mapOf(
        "param" to arguments.filterValues { it is Argument.Value }.mapValues { (_, it) -> (it as Argument.Value).value }
    )

    fun node(written: UidlNode): UidlNode {
        val node = patches[written.id].orEmpty().fold(written, ::patched)
        return node.copy(
            args = node.args?.let { passedOn(it, node.componentId) },
            props = mapped(node.props) { _, value -> read(value) },
            events = node.events?.let { events -> mapped(events) { _, value -> eventActions(value) } },
            children = node.children.map(::node),
            slots = node.slots?.mapValues { (_, nodes) -> nodes.map(::node) },
            visibility = node.visibility?.let { it.copy(condition = expression(it.condition)) },
            repeat = node.repeat?.let(::repeat),
            replacesChildren = node.replacesChildren
        )
    }

    @Suppress("UNCHECKED_CAST")
    private fun patched(node: UidlNode, patch: Map<*, *>): UidlNode {
        fun changed(field: String) = patch[field] as? Map<String, Any?>
        return node.copy(
            props = node.props + changed("props").orEmpty(),
            style = changed("style")?.let { node.style.orEmpty() + it } ?: node.style,
            args = changed("args")?.let { node.args.orEmpty() + it } ?: node.args,
            visibility = changed("visibility")?.let(UidlVisibility::fromMap) ?: node.visibility,
            themeRef = patch["themeRef"] as? String ?: node.themeRef
        )
    }

    /** Whether the document wrote the argument that [path] reads. */
    private fun isWritten(path: String): Boolean = (arguments[path.split('.')[1]] as? Argument.Value)?.isWritten == true

    /** What a reference to a parameter gives where a value is read, or `null` for nothing. */
    private fun given(path: String): Any? {
        val value = BindingResolver.resolvePath(path, scope) ?: return null
        return if (isWritten(path) && !isResolvable(value)) value else literal(value)
    }

    /** The actions a value gives when it is a reference to a parameter that holds actions. */
    private fun actionsAt(value: Any?): List<*>? {
        val name = paramPathOf(value)?.removePrefix("param.")
        val argument = arguments[name] as? Argument.Actions ?: return null
        budget.take(argument.size)
        return argument.actions
    }

    /** A prop or an argument. One that reads a parameter without an argument is as if it was not written. */
    private fun read(value: Any?): Any? {
        val path = paramPathOf(value)
        if (path != null) return given(path)
        return if (isResolvable(value)) value(value, 0) else value
    }

    /** The arguments that an instance inside the definition gives to the component it names. */
    private fun passedOn(args: Map<String, Any?>, componentId: String?): Map<String, Any?> {
        val declared = componentId?.let(definitions)?.params
        return mapped(args) { name, value ->
            val isAction = (declared?.get(name) as? Map<*, *>)?.get("type") == "action"
            val path = paramPathOf(value)
            when {
                !isAction -> read(value)
                path != null -> actionsAt(value) ?: given(path)
                (value is Map<*, *> || value is List<*>) && !isResolvable(value) -> actions(actionList(value), 0)
                else -> null
            }
        }
    }

    /** The actions of an event. One whose actions are a parameter without an argument does nothing. */
    private fun eventActions(value: Any?): Any? = when {
        paramPathOf(value) != null -> actionsAt(value)
        value is List<*> -> actions(value, 0)
        else -> action(value, 0)
    }

    /** A list of actions, in which a parameter that holds actions stands for all of them. */
    private fun actions(list: List<*>, depth: Int): List<Any?> = list.flatMap { item ->
        if (paramPathOf(item) != null) actionsAt(item).orEmpty() else listOf(action(item, depth))
    }

    private fun action(action: Any?, depth: Int): Any? {
        CopyBudget.checkDepth(depth)
        if (paramPathOf(action) != null) return mapOf("sequence" to actionsAt(action).orEmpty())
        if (action !is Map<*, *>) return action
        return mapped(action) { kind, config ->
            when {
                kind == "sequence" && config is List<*> -> actions(config, depth + 1)
                config is Map<*, *> -> mapped(config) { key, value -> field(kind, key, value, depth + 1) }
                else -> config
            }
        }
    }

    private fun field(kind: String, key: String, value: Any?, depth: Int): Any? {
        if (key in FOLLOW_UP_KEYS) return action(value, depth)
        if (kind == "if" && key == "condition") return expression(value)
        val path = paramPathOf(value)
        return when {
            path == null -> if (kind in DEEP_KINDS || isResolvable(value)) value(value, depth) else value
            key in PLAIN_FIELDS[kind].orEmpty() -> BindingResolver.resolvePath(path, scope)
            key == WRITTEN_FIELDS[kind] && !isWritten(path) -> value
            // A field that gets nothing is as if it was not written, but `setState` always writes a value.
            else -> given(path) ?: if (kind == "setState" && key == "value") literal(null) else null
        }
    }

    /** A value of an action, however deep a parameter is inside it, or a prop or argument that is an expression. */
    private fun value(value: Any?, depth: Int): Any? {
        CopyBudget.checkDepth(depth)
        if (value is List<*>) return value.map { value(it, depth + 1) }
        if (value !is Map<*, *>) return value
        val path = paramPathOf(value)
        if (path != null) return given(path) ?: literal(null)
        return mapped(value) { key, entry -> if (key == "\$expr") expression(entry) else value(entry, depth + 1) }
    }

    /** The rows of a repeat, or the name of their data source. */
    private fun repeat(repeat: UidlRepeat): UidlRepeat {
        val path = paramPathOf(repeat.dataSource) ?: return repeat
        return repeat.copy(dataSource = BindingResolver.resolvePath(path, scope))
    }

    /**
     * An expression in which every read of a parameter is the value it gives. What is nested too deep
     * to be evaluated stays as it is, and gives nothing.
     */
    private fun expression(expr: Any?, depth: Int = 0): Any? {
        if (depth > 2 * Constants.MAX_EXPRESSION_DEPTH + 2) return expr
        if (expr is List<*>) return expr.map { expression(it, depth + 1) }
        if (expr !is Map<*, *> || "literal" in expr) return expr
        val path = if ("\$bind" in expr) expr["\$bind"] else expr["path"]
        return when {
            isParamPath(path) -> mapOf("literal" to BindingResolver.resolvePath(path as String, scope))
            "agg" in expr && isParamPath(expr["over"]) -> mapOf("literal" to ExpressionEvaluator.evaluate(expr, scope))
            else -> mapped(expr) { _, operand -> expression(operand, depth + 1) }
        }
    }

    private companion object {
        /** The keys under which an action holds one action that follows it. */
        val FOLLOW_UP_KEYS = setOf("then", "else", "onSuccess", "onError")

        /** The actions that work out a `$bind` or an `$expr` however deep it is in one of their fields. */
        val DEEP_KINDS = setOf("mutate", "command", "download")

        /** The fields that an action hands on as they are, where data can do no more than be sent or shown. */
        val PLAIN_FIELDS = mapOf(
            "api" to setOf("body"),
            "showSnackbar" to setOf("message", "duration"),
            "showDialog" to setOf("title", "content")
        )

        /**
         * The fields that this runtime also reads from a binding, and that data never decides
         * (actions.md). A reference to a parameter stays there, and the action is refused.
         */
        val WRITTEN_FIELDS = mapOf("api" to "url", "query" to "target")
    }
}
