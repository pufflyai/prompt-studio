import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { Plus } from "lucide-react";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { addRule, newRule, setConjunction, setRuleAt } from "./collection-view-rules";
import { FilterRuleRow } from "./filter-rule-row";
import type { RuleValueOption } from "./filter-rule-value";

export interface AdvancedFilterMenuProps {
  /** The filterable fields, in menu order. */
  fields: AttributeDescriptor[];
  filter: ViewFilterGroup;
  optionsFor: (field: AttributeDescriptor) => RuleValueOption[];
  onChange: (filter: ViewFilterGroup) => void;
}

/** All rules share one conjunction. */
export const AdvancedFilterMenu = (props: AdvancedFilterMenuProps) => {
  const { fields, filter, optionsFor, onChange } = props;
  const firstField = fields[0];

  return (
    <div
      className="pstdio-stack"
      data-testid="advanced-filter-menu"
      style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}
    >
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", paddingInline: "var(--pstdio-space-md)" }}>
        {filter.rules.map((rule, index) => (
          <FilterRuleRow
            key={`${index}:${rule.attributeId}`}
            index={index}
            conjunction={filter.conjunction}
            onConjunctionChange={(conjunction) => onChange(setConjunction(filter, conjunction))}
            fields={fields}
            rule={rule}
            optionsFor={optionsFor}
            onChange={(next) => onChange(setRuleAt(filter, index, next))}
            onDelete={() => onChange(setRuleAt(filter, index, undefined))}
          />
        ))}
        {filter.rules.length === 0 ? (
          <div className="pstdio-filter-label pstdio-filter-muted" style={{ paddingBlock: "var(--pstdio-space-xs)" }}>
            No filter rules. Add one to narrow this view.
          </div>
        ) : null}
      </div>
      <div style={{ borderTopWidth: "1px", borderTopStyle: "solid", borderColor: "var(--pstdio-border-subtle)" }} />
      <div
        className="pstdio-row"
        style={{
          gap: "var(--pstdio-space-xs)",
          paddingInline: "var(--pstdio-space-xs)",
          paddingBottom: "var(--pstdio-space-xs)",
        }}
      >
        {firstField ? (
          <Button data-size="xs" data-variant="ghost" onClick={() => onChange(addRule(filter, newRule(firstField)))}>
            <Plus size={14} aria-hidden />
            Add filter rule
          </Button>
        ) : null}
      </div>
    </div>
  );
};
