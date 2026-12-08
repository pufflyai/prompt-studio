/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { ChevronRight, ListFilter, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { emptyFilter, type FilterState, filterCount, filterOperator, setFilterValues } from "./collection-filter-state";
import { EmptyState } from "./feedback";
import { FilterButtonGroup } from "./filter-button-group";
import { Badge, muted, row } from "./layout";
import { PickerSearch } from "./picker-search";

export interface FilterField {
  id: string;
  label: string;
  icon: LucideIcon;
  options: readonly { id: string; label: string; count?: number }[];
}

export {
  emptyFilter,
  equalFilters,
  type FilterOperator,
  type FilterState,
  filterCount,
  matchesFilter,
} from "./collection-filter-state";
export const filterOptions = (values: string[]) =>
  [...new Set(values)].map((value) => ({
    id: value,
    label: value,
    count: values.filter((entry) => entry === value).length,
  }));

const divider = "var(--pstdio-border-width) solid var(--pstdio-border-subtle)";
const results = css({ minBlockSize: "var(--pstdio-card-basis)" });
const columns = css({
  display: "grid",
  gridTemplateColumns: "minmax(0, 42%) minmax(0, 1fr)",
  "& > div": { minInlineSize: 0, padding: "var(--ui-spacing)", alignContent: "start" },
  "& > div + div": { borderInlineStart: divider, display: "grid", gap: "var(--ui-spacing)" },
});
const property = css({
  inlineSize: "100%",
  justifyContent: "flex-start",
  "& > span": { overflow: "hidden", textOverflow: "ellipsis" },
  "& > svg:last-child": { marginInlineStart: "auto", flexShrink: 0 },
});
const toolbar = css({ padding: "var(--ui-spacing)", justifyContent: "space-between", borderBlockStart: divider });

interface FilterPickerProps {
  fields: readonly FilterField[];
  filter: FilterState;
  onChange: (filter: FilterState) => void;
  defaultFieldId?: string;
}

export const FilterPicker = ({ fields, filter, onChange, defaultFieldId }: FilterPickerProps) => {
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState(defaultFieldId ?? fields[0]?.id);
  const [advanced, setAdvanced] = useState(filter.match === "any");
  const needle = query.trim().toLocaleLowerCase();
  const matches = (label: string) => label.toLocaleLowerCase().includes(needle);
  const shown = fields.flatMap((field) => {
    if (matches(field.label)) return [field];
    const options = field.options.filter(({ label }) => matches(label));
    return options.length ? [{ ...field, options }] : [];
  });
  const active = shown.find(({ id }) => id === activeId) ?? shown[0];
  return (
    <>
      <PickerSearch label="Filter properties and values" placeholder="Filter by…" value={query} onChange={setQuery} />
      {active ? (
        <div css={[results, columns]}>
          <div>
            {shown.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                className="pstdio-action-quiet"
                css={property}
                data-menu-row=""
                aria-pressed={active.id === id}
                onClick={() => setActiveId(id)}
              >
                <Icon aria-hidden="true" /> <span>{label}</span> <ChevronRight aria-hidden="true" />
              </Button>
            ))}
          </div>
          <div>
            {active.options.map(({ id, label, count }) => {
              const current = filter.values[active.id] ?? [];
              const selected = current.includes(id);
              return (
                <Button
                  key={id}
                  data-variant="ghost"
                  className="pstdio-menu-option"
                  aria-pressed={selected}
                  aria-description={
                    count === undefined ? undefined : `${count} matching ${count === 1 ? "item" : "items"}`
                  }
                  onClick={() => {
                    const next = selected ? current.filter((entry) => entry !== id) : [...current, id];
                    onChange(setFilterValues(filter, active.id, next));
                  }}
                >
                  <span>{label}</span>
                  {count !== undefined && <Badge aria-hidden="true">{count}</Badge>}
                </Button>
              );
            })}
            {!active.options.length && <span css={muted}>No values</span>}
          </div>
        </div>
      ) : (
        <EmptyState css={[results, muted]} role="status">
          No matching properties or values
        </EmptyState>
      )}
      {advanced && (
        <fieldset css={[row, { border: 0, margin: 0 }, toolbar]} aria-label="Filter rule matching">
          <Button
            className="pstdio-action-quiet"
            aria-pressed={filter.match === "all"}
            onClick={() => onChange({ ...filter, match: "all" })}
          >
            Match all
          </Button>
          <Button
            className="pstdio-action-quiet"
            aria-pressed={filter.match === "any"}
            onClick={() => onChange({ ...filter, match: "any" })}
          >
            Match any
          </Button>
        </fieldset>
      )}
      <div css={[row, toolbar]}>
        <Button className="pstdio-action-quiet" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          <ListFilter aria-hidden="true" /> <span>Advanced filter</span>
        </Button>
        <Button className="pstdio-action-quiet" disabled={!filterCount(filter)} onClick={() => onChange(emptyFilter)}>
          Clear all
        </Button>
      </div>
    </>
  );
};

export const FilterChips = ({ fields, filter, onChange }: FilterPickerProps) => (
  <>
    {fields.map(({ id, label, icon: Icon, options }) => {
      const selected = filter.values[id];
      if (!selected?.length) return null;
      return (
        <FilterButtonGroup
          key={id}
          label={label}
          icon={<Icon aria-hidden="true" data-pstdio-icon="base" />}
          options={options}
          selected={selected}
          operator={filterOperator(filter, id)}
          onOperatorChange={(operator) => onChange({ ...filter, operators: { ...filter.operators, [id]: operator } })}
          onChange={(values) => onChange(setFilterValues(filter, id, values))}
        />
      );
    })}
  </>
);
