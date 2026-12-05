/**
 * True when `value` holds `key` as its own property. The runtime uses it wherever the shape of
 * a document selects behaviour (an action kind, an expression operator, a `$bind` marker), so a
 * key that other code on the page left on `Object.prototype` never selects anything.
 */
export function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}
