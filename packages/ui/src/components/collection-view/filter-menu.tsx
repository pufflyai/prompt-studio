import type { ViewFilterGroup, ViewFilterRule } from "@pstdio/sdk/extensions";
import { Input } from "@ui-sdk/react/input";
import { ChevronRight, ListFilter, Search } from "lucide-react";
import { useState } from "react";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { ListRow } from "../list-row/list-row";
import { fieldIcon } from "./collection-view-field-icon";
import { isOptionField } from "./collection-view-fields";
import { FilterPickerScroll } from "./filter-picker-scroll";
import { FilterPickerValues } from "./filter-picker-values";
import type { RuleValueOption } from "./filter-rule-value";
import "./filter-picker.css";

export interface FilterMenuProps {
  /** The filterable fields, in menu order. */
  fields: AttributeDescriptor[];
  filter: ViewFilterGroup;
  optionsFor: (field: AttributeDescriptor) => RuleValueOption[];
  onSelectRule: (rule: ViewFilterRule) => void;
  onAddAdvanced?: () => void;
  onClear?: () => void;
}

/** Browse properties and select values before closing the picker. */
export const FilterMenu = (props: FilterMenuProps) => {
  const { fields, filter, optionsFor, onSelectRule } = props;
  const [query, setQuery] = useState("");
  const optionFields = fields.filter(isOptionField);
  const [activeId, setActiveId] = useState(optionFields[0]?.id ?? fields[0]?.id ?? "");
  const needle = query.trim().toLocaleLowerCase();
  const visible = fields.filter((field) => field.label.toLocaleLowerCase().includes(needle));
  const active = visible.find((field) => field.id === activeId);

  return (
    <div data-testid="filter-menu" className="pstdio-filter-picker">
      <div className="pstdio-filter-picker-search">
        <Search size={14} aria-hidden />
        <Input
          autoFocus
          aria-label="Filter properties"
          value={query}
          placeholder="Filter by…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="pstdio-filter-picker-columns">
        <div data-testid="filter-property-column" className="pstdio-filter-picker-properties">
          <FilterPickerScroll>
            {visible.map((field) => {
              const FieldIcon = fieldIcon(field);
              return (
                <ListRow
                  key={field.id}
                  id={field.id}
                  role="button"
                  variant="compact"
                  isSelected={active?.id === field.id}
                  icon={<FieldIcon size={12} aria-hidden />}
                  label={field.label}
                  endContent={<ChevronRight size={12} aria-hidden />}
                  onActivate={() => setActiveId(field.id)}
                />
              );
            })}
          </FilterPickerScroll>
        </div>
        <div data-testid="filter-value-column" className="pstdio-filter-picker-values">
          {active ? (
            <FilterPickerValues
              field={active}
              rule={filter.rules.find((rule) => rule.attributeId === active.id)}
              options={optionsFor(active)}
              onSelectRule={onSelectRule}
            />
          ) : null}
        </div>
      </div>
      {props.onAddAdvanced || props.onClear ? (
        <footer className="pstdio-filter-picker-footer" data-testid="filter-menu-footer">
          {props.onAddAdvanced ? (
            <ListRow
              id="advanced-filter"
              role="button"
              variant="compact"
              label="Advanced filter"
              icon={<ListFilter size={12} aria-hidden />}
              onActivate={props.onAddAdvanced}
            />
          ) : (
            <span />
          )}
          {props.onClear ? (
            <ListRow
              id="clear-all"
              role="button"
              aria-label="Clear all"
              variant="compact"
              label=""
              endContent={<span>Clear all</span>}
              disabled={filter.rules.length === 0 && !filter.groups?.length}
              onActivate={props.onClear}
            />
          ) : null}
        </footer>
      ) : null}
    </div>
  );
};
