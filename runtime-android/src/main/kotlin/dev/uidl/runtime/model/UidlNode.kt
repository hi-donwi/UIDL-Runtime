package dev.uidl.runtime.model

data class UidlVisibility(
    val condition: Any?
) {
    companion object {
        @Suppress("UNCHECKED_CAST")
        fun fromMap(map: Map<String, Any?>): UidlVisibility {
            return UidlVisibility(condition = map["condition"])
        }
    }
}

/**
 * One node for each row of [dataSource]: the name of a data source, or the rows themselves. The
 * node and those inside it read the row as `local.<asItem>` and its place as `local.index`.
 *
 * A document names the row with `itemName`. [asItem] is also read from `as`, and a second name
 * for the place ([indexKey]) from `index`, the names earlier versions of this runtime used.
 */
data class UidlRepeat(
    val dataSource: Any?,
    val asItem: String = "item",
    val indexKey: String? = null
) {
    companion object {
        @Suppress("UNCHECKED_CAST")
        fun fromMap(map: Map<String, Any?>): UidlRepeat {
            return UidlRepeat(
                dataSource = map["dataSource"],
                asItem = ((map["itemName"] ?: map["as"]) as? String) ?: "item",
                indexKey = map["index"] as? String
            )
        }
    }
}

data class UidlNode(
    val id: String,
    val type: String,
    val componentId: String? = null,
    val props: Map<String, Any?> = emptyMap(),
    val style: Map<String, Any?>? = null,
    val events: Map<String, Any?>? = null,
    val children: List<UidlNode> = emptyList(),
    val slots: Map<String, List<UidlNode>>? = null,
    val visibility: UidlVisibility? = null,
    val repeat: UidlRepeat? = null,
    val themeRef: String? = null,
    val testId: String? = null,
    /** Whether an instance shows its own children, even none, in place of those of its definition. */
    val replacesChildren: Boolean = children.isNotEmpty(),
    /** What an instance gives for the parameters of its definition (ADR-0029). */
    val args: Map<String, Any?>? = null,
    /** On a definition: each parameter it takes, by its name. */
    val params: Map<String, Any?>? = null,
    /** On a definition: by the name of a parameter, a value of it and the id of a node, what that node has instead. */
    val variants: Map<String, Any?>? = null
) {
    companion object {
        @Suppress("UNCHECKED_CAST")
        fun fromMap(map: Map<String, Any?>): UidlNode {
            val id = (map["id"] as? String) ?: ""
            val type = (map["type"] as? String) ?: ""

            val rawChildren = map["children"] as? List<*>
            val parsedChildren = rawChildren?.mapNotNull { item ->
                (item as? Map<String, Any?>)?.let { fromMap(it) }
            } ?: emptyList()

            val rawSlots = map["slots"] as? Map<String, *>
            val parsedSlots = rawSlots?.mapValues { (_, slotChildren) ->
                (slotChildren as? List<*>)?.mapNotNull { item ->
                    (item as? Map<String, Any?>)?.let { fromMap(it) }
                } ?: emptyList()
            }

            val rawVisibility = map["visibility"] as? Map<String, Any?>
            val parsedVisibility = rawVisibility?.let { UidlVisibility.fromMap(it) }

            val rawRepeat = map["repeat"] as? Map<String, Any?>
            val parsedRepeat = rawRepeat?.let { UidlRepeat.fromMap(it) }

            return UidlNode(
                id = id,
                type = type,
                componentId = map["componentId"] as? String,
                props = (map["props"] as? Map<String, Any?>) ?: emptyMap(),
                style = map["style"] as? Map<String, Any?>,
                events = map["events"] as? Map<String, Any?>,
                children = parsedChildren,
                slots = parsedSlots,
                visibility = parsedVisibility,
                repeat = parsedRepeat,
                themeRef = map["themeRef"] as? String,
                testId = map["testId"] as? String,
                replacesChildren = rawChildren != null,
                args = map["args"] as? Map<String, Any?>,
                params = map["params"] as? Map<String, Any?>,
                variants = map["variants"] as? Map<String, Any?>
            )
        }
    }
}
