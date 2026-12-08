export type FilterOperator = "is" | "is-not";

export interface FilterState {
  match: "all" | "any";
  values: Record<string, string[]>;
  operators?: Readonly<Record<string, FilterOperator>>;
}

export const emptyFilter: FilterState = { match: "all", values: {} };
export const filterCount = (filter: FilterState) =>
  Object.values(filter.values).filter((values) => values.length).length;
export const filterOperator = (filter: FilterState, field: string): FilterOperator => filter.operators?.[field] ?? "is";

export const setFilterValues = (filter: FilterState, field: string, selected: string[]): FilterState => {
  const values = { ...filter.values };
  if (selected.length) {
    values[field] = selected;
    return { ...filter, values };
  }
  delete values[field];
  const operators = { ...filter.operators };
  delete operators[field];
  return { match: filter.match, values, ...(Object.keys(operators).length ? { operators } : {}) };
};

export const matchesFilter = (filter: FilterState, record: Readonly<Record<string, string>>) => {
  const checks = Object.entries(filter.values).flatMap(([field, values]) => {
    if (!values.length) return [];
    const includes = values.includes(record[field]);
    return [filterOperator(filter, field) === "is-not" ? !includes : includes];
  });
  return !checks.length || (filter.match === "any" ? checks.some(Boolean) : checks.every(Boolean));
};

export const equalFilters = (first: FilterState, second: FilterState) =>
  first.match === second.match &&
  filterCount(first) === filterCount(second) &&
  Object.entries(first.values).every(([field, values]) => {
    if (!values.length) return true;
    const other = second.values[field];
    return (
      values.length === other?.length &&
      filterOperator(first, field) === filterOperator(second, field) &&
      values.every((value) => other.includes(value))
    );
  });
