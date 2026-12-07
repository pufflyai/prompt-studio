import { HStack, Icon, Input, Stack, Text } from "@chakra-ui/react";
import type { ViewFilterGroup, ViewFilterRule } from "@pstdio/sdk/extensions";
import { ChevronRight, ListFilter, Search } from "lucide-react";
import { useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { ListRow } from "../list-row/list-row";
import { fieldIcon } from "./collection-view-field-icon";
import { isOptionField } from "./collection-view-fields";
import { FilterPickerValues } from "./filter-picker-values";
import type { RuleValueOption } from "./filter-rule-value";

export interface FilterMenuProps {
  /** The filterable fields, in menu order. */
  fields: AttributeDescriptor[];
  filter: ViewFilterGroup;
  optionsFor: (field: AttributeDescriptor) => RuleValueOption[];
  onSelectRule: (rule: ViewFilterRule) => void;
  onAddAdvanced?: () => void;
  onClear?: () => void;
}

const contentProps = { p: "2xs", display: "flex", flexDirection: "column", gap: "1px" } as const;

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
    <Stack data-testid="filter-menu" layerStyle="filterPicker" gap="0" overflow="hidden">
      <HStack
        height="2.25rem"
        gap="xs"
        paddingX="sm"
        borderBottomWidth="1px"
        borderColor="border.subtle"
        outlineOffset="-1px"
        _focusWithin={{ outline: "1px solid", outlineColor: "border.accent" }}
      >
        <Icon as={Search} boxSize="0.875rem" color="fg.muted" />
        <Input
          autoFocus
          aria-label="Filter properties"
          value={query}
          placeholder="Filter by…"
          variant="flushed"
          border="0"
          _focusVisible={{ outline: "none", boxShadow: "none" }}
          height="full"
          padding="0"
          onChange={(event) => setQuery(event.target.value)}
        />
      </HStack>
      <div className="pstdio-row" style={{ alignItems: "stretch", gap: 0, flex: "1", minHeight: 0 }}>
        <div
          className="pstdio-stack"
          data-testid="filter-property-column"
          style={{
            width: "11.75rem",
            flexShrink: "0",
            borderRightWidth: "1px",
            borderRightStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
            gap: 0,
            minHeight: 0,
          }}
        >
          <ScrollArea flex="1" minH="0" viewportProps={{ overscrollBehavior: "contain" }} contentProps={contentProps}>
            {visible.map((field) => (
              <ListRow
                key={field.id}
                id={field.id}
                role="button"
                variant="compact"
                isSelected={active?.id === field.id}
                icon={<Icon as={fieldIcon(field)} boxSize="3" />}
                label={field.label}
                endContent={<Icon as={ChevronRight} boxSize="3" color="fg.subtle" />}
                onActivate={() => setActiveId(field.id)}
              />
            ))}
          </ScrollArea>
        </div>
        <div className="pstdio-stack" style={{ flex: "1", minWidth: 0, minHeight: 0, gap: 0 }}>
          {active ? (
            <div data-testid="filter-value-column" style={{ flex: "1", minHeight: 0 }}>
              <FilterPickerValues
                field={active}
                rule={filter.rules.find((rule) => rule.attributeId === active.id)}
                options={optionsFor(active)}
                onSelectRule={onSelectRule}
              />
            </div>
          ) : null}
        </div>
      </div>
      {props.onAddAdvanced || props.onClear ? (
        <div
          className="pstdio-row"
          data-testid="filter-menu-footer"
          style={{
            padding: "var(--pstdio-space-xs)",
            borderTopWidth: "1px",
            borderTopStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          {props.onAddAdvanced ? (
            <ListRow
              id="advanced-filter"
              role="button"
              variant="compact"
              flex="1"
              label="Advanced filter"
              icon={<Icon as={ListFilter} boxSize="3" />}
              onActivate={props.onAddAdvanced}
            />
          ) : (
            <div style={{ flex: "1" }} />
          )}
          {props.onClear ? (
            <ListRow
              id="clear-all"
              role="button"
              aria-label="Clear all"
              variant="compact"
              flex="1"
              label=""
              endContent={<Text textStyle="label/S/regular">Clear all</Text>}
              disabled={filter.rules.length === 0 && !filter.groups?.length}
              onActivate={props.onClear}
            />
          ) : null}
        </div>
      ) : null}
    </Stack>
  );
};
