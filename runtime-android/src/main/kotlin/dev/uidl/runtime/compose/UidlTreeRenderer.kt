package dev.uidl.runtime.compose

import dev.uidl.runtime.actions.ActionDispatcher
import dev.uidl.runtime.data.DataSources
import dev.uidl.runtime.model.UidlDocument
import dev.uidl.runtime.model.UidlNode
import dev.uidl.runtime.spec.UidlErrorCodes

/**
 * Host-agnostic render tree. The JVM test harness cannot depend on AndroidX Compose;
 * a Compose host maps these nodes onto `@Composable` functions.
 */
data class UidlRenderedNode(
    val id: String,
    val type: String,
    val props: Map<String, Any?> = emptyMap(),
    val children: List<UidlRenderedNode> = emptyList()
)

/**
 * Stateful view of one document: render the tree, then dispatch node events
 * (for example Button `onClick`) through [ActionDispatcher].
 *
 * The host gives the rows it has already loaded in [data], and hands over later ones with
 * [setRows]. The arrays a document declares are there from the start.
 *
 * Unless the host sets [onFailure], a node that cannot be rendered fails the whole render.
 */
class UidlDocumentSession(
    private val document: UidlDocument,
    data: Map<String, List<*>> = emptyMap(),
    session: Map<String, Any?> = emptyMap(),
    route: Map<String, Any?> = emptyMap(),
    private val registry: UidlComponentRegistry<UidlRenderedNode> = UidlTreeRenderer.defaultRegistry(),
    private val onFailure: ((UidlRenderFailure) -> Unit)? = null
) {
    private val state: MutableMap<String, Any?> = document.initialState.toMutableMap()
    private val sources = DataSources(document.dataSources, state, session)
    private val scope: Map<String, Any?> = mapOf(
        "state" to state,
        "data" to sources.rows,
        "session" to session,
        "route" to route
    )

    /**
     * Runs the actions of the document. Set its handlers to give the document what it asks for:
     * `session.actions.onRequest`, `onNavigate`, `onSnackbar` and the others.
     */
    val actions: ActionDispatcher = ActionDispatcher(state, scope).also { it.sources = sources }

    /** The events of the nodes the last render showed, by id. */
    private var shownEvents: Map<String, Map<String, Any?>> = emptyMap()

    init {
        data.forEach { (name, given) -> setRows(name, given) }
    }

    fun render(): UidlRenderedNode {
        val base = UidlRenderContext(
            state = state,
            scope = scope,
            onEvent = { nodeId, eventName, payload -> dispatch(nodeId, eventName, payload) }
        )
        val position = UidlRenderPosition(document.components)
        val context = if (onFailure == null) base else base.copy(onFailure = onFailure)
        val tree = UidlTreeRenderer.renderNode(document.root, context.copy(position = position), registry)
        shownEvents = position.events
        return tree
    }

    /** Gives the data source [name] the rows the host has loaded. The next render shows them. */
    fun setRows(name: String, rows: List<*>, total: Number? = rows.size) = sources.show(name, rows, total)

    /**
     * Asks `actions.onRequest` for the rows of every `$query` source whose query is not the one it was
     * last asked with. Call it when the document is first shown and after a change of the state, so a
     * filter bound to the state is followed. It does nothing for a host that hands over its rows with
     * [setRows] and has no `onRequest`.
     */
    fun loadSources() = actions.loadChangedSources()

    fun click(nodeId: String) {
        dispatch(nodeId, "onClick", null)
    }

    fun change(nodeId: String, value: Any?) {
        dispatch(nodeId, "onChange", value)
    }

    private fun dispatch(nodeId: String, eventName: String, payload: Any?) {
        // The id of an item of a repeat, and of a node of a definition, is known once it is shown.
        val events = shownEvents[nodeId]
            ?: (findNode(document.root, nodeId) ?: throw IllegalArgumentException("No node with id '$nodeId'")).events
        val action = events?.get(eventName)
            ?: throw IllegalArgumentException("Node '$nodeId' has no '$eventName' handler")
        actions.execute(action, payload)
    }

    private fun findNode(node: UidlNode, id: String): UidlNode? {
        if (node.id == id) return node
        val inside = node.children.asSequence() + node.slots.orEmpty().values.asSequence().flatten()
        return inside.firstNotNullOfOrNull { findNode(it, id) }
    }
}

object UidlTreeRenderer {
    /** React `defaultWidgets` types. Native trees must register every name. */
    val CATALOG_WIDGET_TYPES: List<String> = listOf(
        "Container", "Row", "Column", "Stack", "Spacer", "Divider",
        "Text", "Icon", "Image", "Button", "Badge",
        "TextField", "Checkbox", "Switch", "Slider", "Select", "Textarea", "RadioGroup", "Form",
        "ListView", "GridView", "DataTable", "PageBar", "Chart", "KanbanBoard", "TreeView",
        "Sidebar", "Navbar", "Toolbar",
        "Drawer", "Panel", "Popover", "Dialog", "Snackbar",
        "QRCode", "Barcode", "DataMatrix"
    )

    private val LAYOUT_TYPES = setOf(
        "Container", "Row", "Column", "Stack", "Form",
        "ListView", "GridView", "DataTable", "PageBar", "Chart", "KanbanBoard", "TreeView",
        "Sidebar", "Navbar", "Toolbar",
        "Drawer", "Panel", "Popover", "Dialog", "Snackbar"
    )

    fun defaultRegistry(): UidlComponentRegistry<UidlRenderedNode> {
        val registry = UidlComponentRegistry<UidlRenderedNode>()
        fun registerLayout(type: String) {
            registry.register(type) { node, context ->
                UidlRenderedNode(
                    id = node.id,
                    type = type,
                    props = node.props,
                    children = renderChildren(node, context, registry)
                )
            }
        }
        fun registerLeaf(type: String) {
            registry.register(type) { node, _ ->
                UidlRenderedNode(
                    id = node.id,
                    type = type,
                    props = node.props
                )
            }
        }
        for (type in CATALOG_WIDGET_TYPES) {
            if (type in LAYOUT_TYPES) registerLayout(type) else registerLeaf(type)
        }

        fun text(id: String, value: String) =
            UidlRenderedNode(id = id, type = "Text", props = mapOf("value" to value))

        fun mapsOf(value: Any?): List<Map<*, *>> {
            val list = value as? List<*> ?: return emptyList()
            return list.filterIsInstance<Map<*, *>>()
        }

        registry.register("DataTable") { node, _ ->
            val columns = mapsOf(node.props["columns"])
            val rows = mapsOf(node.props["rows"])
            // A cell is made when it is read, so a long table costs no more than what is shown of it.
            val texts = object : AbstractList<UidlRenderedNode>() {
                override val size = columns.size * (rows.size + 1)

                override fun get(index: Int): UidlRenderedNode {
                    if (index !in indices) throw IndexOutOfBoundsException("No text $index in a table of $size")
                    val c = index % columns.size
                    val r = index / columns.size - 1
                    val key = columns[c]["key"]
                    if (r < 0) return text("${node.id}-col-$c", (columns[c]["label"] ?: key)?.toString() ?: "")
                    return text("${node.id}-cell-$r-$c", "${rows[r][key] ?: ""}")
                }
            }
            UidlRenderedNode(id = node.id, type = "DataTable", props = node.props, children = texts)
        }

        registry.register("Chart") { node, _ ->
            val xKey = node.props["xKey"]?.toString() ?: "x"
            val rows = mapsOf(node.props["rows"])
            val texts = mutableListOf<UidlRenderedNode>()
            node.props["title"]?.toString()?.takeIf { it.isNotEmpty() }?.let {
                texts.add(text("${node.id}-title", it))
            }
            rows.forEachIndexed { i, row ->
                texts.add(text("${node.id}-x-$i", row[xKey]?.toString() ?: ""))
            }
            UidlRenderedNode(id = node.id, type = "Chart", props = node.props, children = texts)
        }

        registry.register("Dialog") { node, context ->
            if (node.props["open"] == false) {
                return@register UidlRenderedNode(id = node.id, type = "Dialog", props = node.props)
            }
            val texts = mutableListOf<UidlRenderedNode>()
            node.props["title"]?.toString()?.takeIf { it.isNotEmpty() }?.let {
                texts.add(text("${node.id}-title", it))
            }
            node.props["content"]?.toString()?.takeIf { it.isNotEmpty() }?.let {
                texts.add(text("${node.id}-content", it))
            }
            texts.addAll(renderChildren(node, context, registry))
            UidlRenderedNode(id = node.id, type = "Dialog", props = node.props, children = texts)
        }

        registry.register("KanbanBoard") { node, _ ->
            val columns = mapsOf(node.props["columns"])
            val rows = mapsOf(node.props["rows"])
            val texts = mutableListOf<UidlRenderedNode>()
            node.props["title"]?.toString()?.takeIf { it.isNotEmpty() }?.let {
                texts.add(text("${node.id}-title", it))
            }
            columns.forEachIndexed { i, column ->
                texts.add(text("${node.id}-col-$i", column["title"]?.toString() ?: column["id"]?.toString() ?: ""))
                rows.filter { it["columnId"] == column["id"] }.forEachIndexed { j, card ->
                    texts.add(text("${node.id}-card-$i-$j", card["title"]?.toString() ?: card["label"]?.toString() ?: ""))
                }
            }
            UidlRenderedNode(id = node.id, type = "KanbanBoard", props = node.props, children = texts)
        }

        registry.register("TreeView") { node, _ ->
            val items = mapsOf(node.props["items"]).ifEmpty { mapsOf(node.props["rows"]) }
            val texts = mutableListOf<UidlRenderedNode>()
            node.props["title"]?.toString()?.takeIf { it.isNotEmpty() }?.let {
                texts.add(text("${node.id}-title", it))
            }
            fun walk(nodes: List<Map<*, *>>, prefix: String) {
                nodes.forEachIndexed { i, item ->
                    val label = item["title"]?.toString() ?: item["label"]?.toString() ?: item["id"]?.toString() ?: ""
                    texts.add(text("$prefix-$i", label))
                    walk(mapsOf(item["children"]), "$prefix-$i")
                }
            }
            walk(items, "${node.id}-n")
            UidlRenderedNode(id = node.id, type = "TreeView", props = node.props, children = texts)
        }

        fun registerCode(kind: String) {
            registry.register(kind) { node, _ ->
                val value = node.props["value"]?.toString() ?: ""
                val children = if (value.isEmpty()) emptyList() else listOf(text("${node.id}-value", value))
                UidlRenderedNode(id = node.id, type = kind, props = node.props, children = children)
            }
        }
        registerCode("QRCode")
        registerCode("Barcode")
        registerCode("DataMatrix")

        registry.register("Drawer") { node, context ->
            val title = node.props["title"]?.toString() ?: "Drawer"
            val texts = mutableListOf(text("${node.id}-title", title))
            texts.addAll(renderChildren(node, context, registry))
            UidlRenderedNode(id = node.id, type = "Drawer", props = node.props, children = texts)
        }

        return registry
    }

    /**
     * Renders [document]. A root that shows no node or several, because it is hidden or
     * repeated, gives a `Container` with its id that holds them.
     */
    fun render(
        document: UidlDocument,
        registry: UidlComponentRegistry<UidlRenderedNode> = defaultRegistry(),
        context: UidlRenderContext? = null
    ): UidlRenderedNode {
        val position = UidlRenderPosition(document.components)
        return renderNode(document.root, (context ?: contextOf(document)).copy(position = position), registry)
    }

    private fun contextOf(document: UidlDocument): UidlRenderContext {
        val state = document.initialState.toMutableMap()
        val data = DataSources(document.dataSources, state, session = emptyMap()).rows
        return UidlRenderContext(
            state = state,
            scope = mapOf("state" to state, "data" to data),
            onEvent = { _, _, _ -> }
        )
    }

    /** Renders [node] as one node: itself, or a `Container` around what it shows instead. */
    fun renderNode(
        node: UidlNode,
        context: UidlRenderContext,
        registry: UidlComponentRegistry<UidlRenderedNode>
    ): UidlRenderedNode {
        val nodes = renderNodes(node, context, registry)
        return nodes.singleOrNull() ?: UidlRenderedNode(id = node.id, type = "Container", children = nodes)
    }

    /** Renders what is inside [node]: its children, then the content of its slots. */
    fun renderChildren(
        node: UidlNode,
        context: UidlRenderContext,
        registry: UidlComponentRegistry<UidlRenderedNode>
    ): List<UidlRenderedNode> {
        val inside = node.children + node.slots.orEmpty().values.flatten()
        return inside.flatMap { renderNodes(it, context, registry) }
    }

    /**
     * Renders what [node] shows: one node, none when it is hidden or left out, or one for each
     * row of its repeat. A definition is expanded, and bindings are resolved.
     */
    fun renderNodes(
        node: UidlNode,
        context: UidlRenderContext,
        registry: UidlComponentRegistry<UidlRenderedNode>
    ): List<UidlRenderedNode> {
        var position = (context.position ?: UidlRenderPosition()).of(node)
        position.visit(context.maxRenderedNodes)

        fun leaveOut(code: String, message: String): List<UidlRenderedNode> {
            context.onFailure(UidlRenderFailure(node.id, code, message))
            return emptyList()
        }

        var shown = node
        var perItem: UidlNode? = null
        val component = node.componentId
        if (!component.isNullOrEmpty()) {
            if (position.isInside(component)) {
                return leaveOut(UidlErrorCodes.DOCUMENT_VALIDATION, "The definition '$component' contains itself")
            }
            val definition = position.definition(component)
                ?: return leaveOut(UidlErrorCodes.UNSUPPORTED_COMPONENT, "The document has no definition '$component'")
            shown = position.instantiate(node, definition, context.scope)
            // The arguments of an instance that is itself repeated can read the row it is shown for.
            if (node.repeat != null && definition.params != null) perItem = definition
            position = position.within(component, node)
        }

        val renderer = registry.get(shown.type)
            ?: return leaveOut(
                UidlErrorCodes.UNSUPPORTED_COMPONENT,
                "No renderer registered for node type '${shown.type}'"
            )
        if (!NodeRules.isVisible(shown, context.scope)) return emptyList()

        fun draw(node: UidlNode, scope: Map<String, Any?>, given: Map<String, Any?>): UidlRenderedNode {
            position.noteEvents(node)
            val resolved = node.copy(props = NodeRules.propsOf(node, scope) + given)
            return renderer.render(resolved, context.copy(scope = scope, position = position.below()))
        }

        val repeat = shown.repeat
        val rows = repeat?.let { NodeRules.rowsOf(it, context.scope) }
        if (repeat == null || rows == null) return listOf(draw(shown, context.scope, emptyMap()))

        return rows.mapIndexedNotNull { index, row ->
            if (index > 0) position.visit(context.maxRenderedNodes)
            val scope = NodeRules.scopeOf(repeat, row, index, context.scope)
            val template = perItem?.let { position.instantiate(node, it, scope) } ?: shown
            if (!NodeRules.isVisible(template, scope)) return@mapIndexedNotNull null
            // A row is data: what looks like a binding in it is not resolved.
            val item = template.copy(
                id = "${node.id}-repeat-$index",
                props = template.props - repeat.asItem,
                repeat = null
            )
            draw(item, scope, mapOf(repeat.asItem to row))
        }
    }
}
