/* Filters a document binds to a control that nobody has used yet. */
import type { Query, QueryFilter } from "../data/types";

const isEmptyValue = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * A filter marked `omitWhenEmpty` is left out while it has no value, so that an unchosen list
 * filter does not ask for rows whose field is empty. The mark never reaches the adapter.
 */
export function withoutEmptyFilters(query: Query): Query {
  if (!Array.isArray(query?.filters)) return query;
  const filters: QueryFilter[] = [];
  for (const filter of query.filters) {
    const { omitWhenEmpty, ...rest } = filter ?? ({} as QueryFilter);
    if (!omitWhenEmpty) filters.push(filter);
    else if (!isEmptyValue(rest.value)) filters.push(rest);
  }
  return { ...query, filters: filters.length > 0 ? filters : undefined };
}
