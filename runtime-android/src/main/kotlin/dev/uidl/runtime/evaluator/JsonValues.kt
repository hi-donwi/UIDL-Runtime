package dev.uidl.runtime.evaluator

/**
 * How the specification reads a JSON value as a boolean, as a number and as an equal value.
 * It names the rules of JavaScript (`Boolean()`, `Number()`, `===`), so they are written out here.
 */

/** What a path that leads to nothing gives. `null` is a value a document can hold. */
internal object Missing

/** `Boolean(value)`: a list and an object count as true, empty or not. */
internal fun isTrue(value: Any?): Boolean {
    return when (value) {
        null, Missing -> false
        is Boolean -> value
        is Number -> value.toDouble() != 0.0 && !value.toDouble().isNaN()
        is String -> value.isNotEmpty()
        else -> true
    }
}

/**
 * `left === right`: plain values by value, and objects and lists only when both are the same one
 * in memory. A missing value equals a missing value and nothing else.
 */
internal fun strictEquals(left: Any?, right: Any?): Boolean {
    return when {
        left is Number && right is Number -> left.toDouble() == right.toDouble()
        left is Map<*, *> || left is List<*> -> left === right
        else -> left == right
    }
}

/** `Number(value)`, or `null` when that is not a finite number. */
internal fun toNumber(value: Any?): Double? {
    return when (value) {
        null -> 0.0
        is Boolean -> if (value) 1.0 else 0.0
        is Number -> value.toDouble().takeIf { it.isFinite() }
        is String -> textToNumber(value)
        // A list is read as its text, so a list of one value reads as that value.
        is List<*> -> when {
            value.isEmpty() -> 0.0
            value.size == 1 && value[0] !is Boolean -> toNumber(value[0])
            else -> null
        }
        else -> null
    }
}

private val DECIMAL = Regex("[+-]?([0-9]+\\.?[0-9]*|\\.[0-9]+)([eE][+-]?[0-9]+)?")

/** `Number(text)`, or `null` when that is not a finite number. */
internal fun textToNumber(text: String): Double? {
    val trimmed = text.trim(::isJsonSpace)
    if (trimmed.isEmpty()) return 0.0
    val radix = when (trimmed.take(2).lowercase()) {
        "0x" -> 16
        "0o" -> 8
        "0b" -> 2
        // `toDouble` also reads "5f", "NaN" and "0x1p3", which are no numbers here.
        else -> return if (DECIMAL.matches(trimmed)) trimmed.toDouble().takeIf { it.isFinite() } else null
    }
    val digits = trimmed.drop(2)
    if (digits.isEmpty() || digits.any { it > 'f' || Character.digit(it, radix) < 0 }) return null
    return digits.toBigInteger(radix).toDouble().takeIf { it.isFinite() }
}

/** The white space that `String.prototype.trim` removes. */
internal fun isJsonSpace(char: Char): Boolean {
    return char == '\uFEFF' || (char.isWhitespace() && char !in '\u001C'..'\u001F' && char != '\u0085')
}

private const val LARGEST_EXACT = 9_007_199_254_740_992.0

/**
 * The JSON value of a computed number. A whole number has no fraction, so that it shows as `5` and
 * not as `5.0`. JSON has no value for a result that is not finite, so that is `null`.
 */
internal fun jsonNumber(value: Double): Number? {
    if (!value.isFinite()) return null
    if (value % 1.0 != 0.0 || value > LARGEST_EXACT || value < -LARGEST_EXACT) return value
    val whole = value.toLong()
    return if (whole in Int.MIN_VALUE..Int.MAX_VALUE) whole.toInt() else whole
}
