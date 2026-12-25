package dev.uidl.runtime.compose

import dev.uidl.runtime.binding.BindingResolver
import dev.uidl.runtime.evaluator.ExpressionEvaluator
import dev.uidl.runtime.model.UidlNode
import dev.uidl.runtime.model.UidlRepeat

/** What a node shows, the same on every runtime: ADR-0027 and `conformance/cases/render`. */
internal object NodeRules {
    /**
     * The node an [instance] of [definition] stands for. What the instance says wins, and it
     * replaces the children and each slot as a whole. The nodes that come from the definition
     * take the id of the instance in front of their own, so two instances share no id.
     */
    fun instantiate(instance: UidlNode, definition: UidlNode): UidlNode {
        val slots = named(definition.slots, instance.id).orEmpty() + instance.slots.orEmpty()
        return definition.copy(
            id = instance.id,
            componentId = null,
            args = null,
            params = null,
            variants = null,
            props = definition.props + instance.props,
            style = merged(definition.style, instance.style),
            events = merged(definition.events, instance.events),
            children = if (instance.replacesChildren) instance.children else named(definition.children, instance.id),
            slots = slots.ifEmpty { null },
            visibility = instance.visibility ?: definition.visibility,
            repeat = instance.repeat ?: definition.repeat,
            themeRef = instance.themeRef ?: definition.themeRef,
            testId = instance.testId ?: definition.testId
        )
    }

    private fun merged(under: Map<String, Any?>?, over: Map<String, Any?>?): Map<String, Any?>? {
        return if (under == null) over else under + over.orEmpty()
    }

    private fun named(slots: Map<String, List<UidlNode>>?, prefix: String): Map<String, List<UidlNode>>? {
        return slots?.mapValues { (_, nodes) -> named(nodes, prefix) }
    }

    private fun named(nodes: List<UidlNode>, prefix: String): List<UidlNode> = nodes.map { node ->
        node.copy(
            id = "${prefix}__${node.id}",
            children = named(node.children, prefix),
            slots = named(node.slots, prefix)
        )
    }

    fun isVisible(node: UidlNode, scope: Map<String, Any?>): Boolean {
        val condition = node.visibility?.condition ?: return true
        return ExpressionEvaluator.evaluateCondition(condition, scope)
    }

    /** The rows a repeat goes through, or null when it names none and the node shows once. */
    fun rowsOf(repeat: UidlRepeat, scope: Map<String, Any?>): List<*>? = when (val source = repeat.dataSource) {
        is List<*> -> source
        is String -> rowsNamed(source, scope)
        else -> null
    }

    private fun rowsNamed(source: String, scope: Map<String, Any?>): List<*>? {
        return (scope["data"] as? Map<*, *>)?.get(source) as? List<*>
    }

    /** The scope of one [row] of a repeat: a `local` layer over the one around it. */
    fun scopeOf(repeat: UidlRepeat, row: Any?, index: Int, scope: Map<String, Any?>): Map<String, Any?> {
        val local = LinkedHashMap<String, Any?>()
        (scope["local"] as? Map<*, *>)?.forEach { (name, value) -> local[name.toString()] = value }
        repeat.indexKey?.let { local[it] = index }
        local[repeat.asItem] = row
        local["index"] = index
        return scope + ("local" to local)
    }

    /** The value of a prop or an argument: what its binding or expression gives, or itself. */
    fun valueOf(value: Any?, scope: Map<String, Any?>): Any? = when {
        value !is Map<*, *> -> value
        value.containsKey("\$bind") -> BindingResolver.resolveBinding(value, scope)
        value.containsKey("\$expr") -> ExpressionEvaluator.evaluate(value, scope)
        else -> value
    }

    /** The props of [node] with their bindings and expressions resolved, and nothing else in them. */
    fun propsOf(node: UidlNode, scope: Map<String, Any?>): Map<String, Any?> {
        val props = node.props.mapValues { (_, value) -> valueOf(value, scope) }
        // A widget that names a data source receives its rows.
        val source = props["dataSource"] as? String
        val rows = if (source != null && props["rows"] == null) rowsNamed(source, scope) else null
        return if (rows == null) props else props + ("rows" to rows)
    }
}
