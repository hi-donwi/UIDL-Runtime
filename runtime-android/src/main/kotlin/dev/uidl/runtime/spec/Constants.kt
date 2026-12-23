package dev.uidl.runtime.spec

object Constants {
    const val MAX_EXPRESSION_DEPTH: Int = 32
    const val MAX_TREE_DEPTH: Int = 32
    const val MAX_NODE_COUNT: Int = 1000

    /** How many nodes one pass renders, unless the host sets another limit (ADR-0026). */
    const val MAX_RENDERED_NODE_COUNT: Int = 100_000

    /** How deep the nodes a pass renders may be nested. */
    const val MAX_RENDERED_NODE_DEPTH: Int = 256
}
