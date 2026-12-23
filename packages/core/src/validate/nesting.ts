/**
 * Runs `check`, which walks a value by calling itself, and gives its result, or says what is wrong
 * when the value is nested deeper than the call stack holds. A document comes from outside the
 * host, so its depth must be an answer of the validator and not an error.
 */
export function checkNested<T>(check: () => T): { result: T; tooDeep?: undefined } | { result?: undefined; tooDeep: string } {
  try {
    return { result: check() };
  } catch (error) {
    if (error instanceof RangeError) return { tooDeep: "The document is nested too deeply to be checked" };
    throw error;
  }
}
