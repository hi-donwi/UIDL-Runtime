package dev.uidl.runtime.evaluator

import dev.uidl.runtime.binding.BindingResolver
import dev.uidl.runtime.spec.Constants

/**
 * Evaluates the expressions of `spec/semantics/expressions.md`.
 *
 * It is total: a missing value, an operand of the wrong kind and a node the grammar does not know
 * give `null`, never an exception. So does the whole of an expression that is nested deeper than
 * [Constants.MAX_EXPRESSION_DEPTH].
 */
object ExpressionEvaluator {

    fun evaluate(expr: Any?, scope: Map<String, Any?>): Any? {
        return resolve(expr, scope).takeUnless { it === Missing }
    }

    fun evaluateCondition(expr: Any?, scope: Map<String, Any?>): Boolean {
        return isTrue(resolve(expr, scope))
    }

    /** The expression is nested too deep. It has no stack trace, as no one ever sees it. */
    private object TooDeep : RuntimeException(null, null, false, false) {
        private fun readResolve(): Any = TooDeep
    }

    /** As [evaluate], with [Missing] for an expression that leads to nothing. */
    internal fun resolve(expr: Any?, scope: Map<String, Any?>): Any? {
        return try {
            evaluateAt(expr, scope, 0)
        } catch (_: TooDeep) {
            Missing
        }
    }

    private fun evaluateAt(expr: Any?, scope: Map<String, Any?>, depth: Int): Any? {
        if (depth > Constants.MAX_EXPRESSION_DEPTH) throw TooDeep
        // A list is no expression, and a plain value is itself.
        if (expr is List<*>) return Missing
        if (expr !is Map<*, *>) return expr

        if (expr.containsKey("literal")) return expr["literal"]
        if (expr.size == 1) {
            val bound = expr["\$bind"]
            if (bound is String) return BindingResolver.find(bound, scope)
            if (expr.containsKey("\$expr")) return evaluateAt(expr["\$expr"], scope, depth + 1)
        }
        val path = expr["path"]
        if (path is String) return BindingResolver.find(path, scope)
        if (expr.containsKey("agg") && expr.containsKey("over")) return aggregate(expr, scope)
        if (expr.containsKey("op")) return canonical(expr, scope, depth + 1)
        return keyed(expr, scope, depth + 1)
    }

    /** The shapes that name their operator, such as `{"op": "eq", "left": ..., "right": ...}`. */
    private fun canonical(node: Map<*, *>, scope: Map<String, Any?>, depth: Int): Any? {
        return when (val op = EARLIER_OPS[node["op"]] ?: node["op"]) {
            "not" -> !isTrue(evaluateAt(operand(node, "v", "right", "left"), scope, depth))
            "if" -> {
                val test = operand(node, "test", "condition")
                apply(op, test, operand(node, "then"), operand(node, "else"), scope, depth)
            }
            else -> apply(op, operand(node, "left"), operand(node, "right"), Missing, scope, depth)
        }
    }

    /**
     * Names that documents for earlier versions of this runtime hold, beside `condition` for `test`
     * and `right` or `left` for `v`. The specification has none of them, nor has another runtime.
     */
    private val EARLIER_OPS: Map<Any?, String> = mapOf("ne" to "neq", "ternary" to "if")

    private fun operand(node: Map<*, *>, vararg names: String): Any? {
        val name = names.firstOrNull(node::containsKey) ?: return Missing
        return node[name]
    }

    private val KEYED_OPS = mapOf(
        "==" to "eq", "!=" to "neq", "and" to "and", "or" to "or", "not" to "not", "if" to "if", "??" to "coalesce"
    )

    /** The shapes that have their operator as a key, such as `{"==": [left, right]}`. */
    private fun keyed(node: Map<*, *>, scope: Map<String, Any?>, depth: Int): Any? {
        for ((key, op) in KEYED_OPS) {
            if (!node.containsKey(key)) continue
            if (op == "not") return !isTrue(evaluateAt(node[key], scope, depth))
            val operands = node[key] as? List<*> ?: return Missing
            fun at(index: Int): Any? = if (index < operands.size) operands[index] else Missing
            return apply(op, at(0), at(1), at(2), scope, depth)
        }
        return Missing
    }

    private fun apply(op: Any?, first: Any?, second: Any?, third: Any?, scope: Map<String, Any?>, depth: Int): Any? {
        fun value(expr: Any?): Any? = evaluateAt(expr, scope, depth)

        /** Both operands as numbers, or `null` when one of them is not a finite number. */
        fun numbers(compute: (Double, Double) -> Any?): Any? {
            val left = toNumber(value(first))
            val right = toNumber(value(second))
            return if (left == null || right == null) null else compute(left, right)
        }

        return when (op) {
            "eq" -> strictEquals(value(first), value(second))
            "neq" -> !strictEquals(value(first), value(second))
            "gt" -> numbers { left, right -> left > right }
            "gte" -> numbers { left, right -> left >= right }
            "lt" -> numbers { left, right -> left < right }
            "lte" -> numbers { left, right -> left <= right }
            "add" -> numbers { left, right -> jsonNumber(left + right) }
            "subtract" -> numbers { left, right -> jsonNumber(left - right) }
            "multiply" -> numbers { left, right -> jsonNumber(left * right) }
            // Dividing by zero is not finite, and `jsonNumber` writes that as `null`.
            "divide" -> numbers { left, right -> jsonNumber(left / right) }
            "and" -> isTrue(value(first)) && isTrue(value(second))
            "or" -> isTrue(value(first)) || isTrue(value(second))
            "if" -> value(if (isTrue(value(first))) second else third)
            "coalesce" -> value(first).let { if (it == null || it === Missing) value(second) else it }
            "contains" -> contains(value(first), value(second))
            "startsWith" -> startsWith(value(first), value(second))
            else -> Missing
        }
    }

    private fun contains(container: Any?, value: Any?): Boolean? {
        return when {
            container is List<*> -> container.any { strictEquals(it, value) }
            container is String && value is String -> container.contains(value)
            else -> null
        }
    }

    private fun startsWith(text: Any?, prefix: Any?): Boolean? {
        return if (text is String && prefix is String) text.startsWith(prefix) else null
    }

    /** Reduces one field of the rows of a collection. A row that holds no number there is skipped. */
    private fun aggregate(node: Map<*, *>, scope: Map<String, Any?>): Any? {
        val reducer = node["agg"]
        if (reducer != "sum" && reducer != "count" && reducer != "avg") return Missing

        val over = node["over"]
        val rows = (if (over is String) BindingResolver.find(over, scope) else null) as? List<*> ?: emptyList<Any?>()
        if (reducer == "count") return rows.size
        val field = node["field"] as? String ?: return 0

        var total = 0.0
        var count = 0
        for (row in rows) {
            val number = when (val value = BindingResolver.child(row, field)) {
                is Number -> toNumber(value)
                is String -> if (value.all(::isJsonSpace)) null else textToNumber(value)
                else -> null
            } ?: continue
            total += number
            count += 1
        }
        return jsonNumber(if (reducer == "avg" && count > 0) total / count else total)
    }
}
