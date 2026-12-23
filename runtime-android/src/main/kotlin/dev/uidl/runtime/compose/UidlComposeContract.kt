package dev.uidl.runtime.compose

import dev.uidl.runtime.model.UidlNode
import dev.uidl.runtime.spec.Constants
import dev.uidl.runtime.spec.UidlException

/**
 * Render context holding runtime state, scope, and callbacks during UI rendering.
 *
 * [onFailure] is told about a node that cannot be rendered, which is then left out. Unless the
 * host sets it, such a node fails the whole pass with a [UidlException].
 *
 * [position] is where in the document a widget is. The renderer sets it, and a widget passes it
 * on with the context when it renders the nodes inside it.
 */
data class UidlRenderContext(
    val state: Map<String, Any?>,
    val scope: Map<String, Any?>,
    val onEvent: (nodeId: String, eventName: String, payload: Any?) -> Unit,
    val onFailure: (UidlRenderFailure) -> Unit = { throw UidlException(it.code, it.message) },
    val maxRenderedNodes: Int = Constants.MAX_RENDERED_NODE_COUNT,
    val position: UidlRenderPosition? = null
)

/** A node that was left out of a render, and why. */
data class UidlRenderFailure(
    val nodeId: String,
    /** `UNSUPPORTED_COMPONENT` for a type or a definition nobody has, `DOCUMENT_VALIDATION` for a definition that contains itself. */
    val code: String,
    val message: String
)

/**
 * Interface representing a platform widget renderer.
 * On Android, this will be implemented by Jetpack Compose @Composable functions.
 */
fun interface UidlWidgetRenderer<T> {
    fun render(node: UidlNode, context: UidlRenderContext): T
}

/**
 * Registry mapping UIDL node types (e.g. "Screen", "Container", "Text", "Button", "List")
 * to platform widget renderers.
 */
class UidlComponentRegistry<T> {
    private val renderers = mutableMapOf<String, UidlWidgetRenderer<T>>()

    fun register(type: String, renderer: UidlWidgetRenderer<T>) {
        renderers[type] = renderer
    }

    fun get(type: String): UidlWidgetRenderer<T>? = renderers[type]

    fun has(type: String): Boolean = renderers.containsKey(type)

    fun registeredTypes(): Set<String> = renderers.keys.toSet()
}
