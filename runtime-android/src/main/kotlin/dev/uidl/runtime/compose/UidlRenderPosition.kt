package dev.uidl.runtime.compose

import dev.uidl.runtime.model.UidlNode
import dev.uidl.runtime.spec.Constants
import dev.uidl.runtime.spec.UidlErrorCodes
import dev.uidl.runtime.spec.UidlException
import java.util.Collections
import java.util.IdentityHashMap

/** Where one pass over a document is. A host only hands it on, as part of [UidlRenderContext]. */
class UidlRenderPosition private constructor(
    private val pass: Pass,
    private val depth: Int,
    private val place: Place?
) {
    /** What the whole pass shares. */
    private class Pass(val definitions: Map<String, UidlNode>) {
        var visited = 0
        val events = mutableMapOf<String, Map<String, Any?>>()
        val budget = CopyBudget()
    }

    /**
     * Inside the content of the definition [name]. The nodes in [given] came with the instance:
     * they were written where the instance is, so they may use the definition again.
     */
    private class Place(val name: String, val outer: Place?, val given: Set<UidlNode>)

    /** Starts a pass over a document that has these [definitions]. */
    internal constructor(definitions: Map<String, UidlNode> = emptyMap()) : this(Pass(definitions), 1, null)

    /** The events of each node rendered so far, by its id. */
    internal val events: Map<String, Map<String, Any?>> get() = pass.events

    internal fun definition(name: String): UidlNode? = pass.definitions[name]

    /** What [instance] of [definition] shows, with the arguments it gives in [scope]. */
    internal fun instantiate(instance: UidlNode, definition: UidlNode, scope: Map<String, Any?>): UidlNode {
        val content = ComponentParams.contentFor(definition, instance, scope, ::definition, pass.budget)
        return NodeRules.instantiate(instance, content)
    }

    internal fun noteEvents(node: UidlNode) {
        node.events?.let { pass.events[node.id] = it }
    }

    /** Counts a node, and refuses the document when it is one too many or too deep (ADR-0026). */
    internal fun visit(maxRenderedNodes: Int) {
        pass.visited += 1
        val problem = when {
            depth > Constants.MAX_RENDERED_NODE_DEPTH ->
                "The rendered nodes are nested deeper than ${Constants.MAX_RENDERED_NODE_DEPTH} levels."
            pass.visited > maxRenderedNodes ->
                "The document renders more than $maxRenderedNodes nodes, the limit of the host."
            else -> return
        }
        throw UidlException(UidlErrorCodes.RENDER, problem)
    }

    /** The position of [node] itself, which is this one unless the node was given to an instance. */
    internal fun of(node: UidlNode): UidlRenderPosition {
        return if (place != null && node in place.given) UidlRenderPosition(pass, depth, place.outer) else this
    }

    internal fun isInside(definition: String): Boolean {
        return generateSequence(place) { it.outer }.any { it.name == definition }
    }

    /** The position of what [instance] shows once its definition [name] is expanded. */
    internal fun within(name: String, instance: UidlNode): UidlRenderPosition {
        val given: MutableSet<UidlNode> = Collections.newSetFromMap(IdentityHashMap())
        given.addAll(instance.children)
        instance.slots?.values?.forEach(given::addAll)
        return UidlRenderPosition(pass, depth, Place(name, place, given))
    }

    /** The position of the nodes inside the one that is here. */
    internal fun below(): UidlRenderPosition = UidlRenderPosition(pass, depth + 1, place)
}
