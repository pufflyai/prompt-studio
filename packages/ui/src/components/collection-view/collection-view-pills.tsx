import { normalizeBooleanViewRule, type ViewFilterRule } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { useCollectionItemLabel } from "./collection-item-label";
import { findField } from "./collection-view-fields";
import { selectRuleValues } from "./collection-view-rules";
import { RuleValueControl, type RuleValueOption } from "./filter-rule-value";
import { ConditionSelect } from "./view-filter-rule-editor";

export interface FilterRulePillProps {
  fields: AttributeDescriptor[];
  rule: ViewFilterRule;
  options: RuleValueOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (rule: ViewFilterRule) => void;
  onRemove: () => void;
}

/** Each part of a filter can be changed without opening another editor. */
export const FilterRulePill = (props: FilterRulePillProps) => {
  const { fields, rule: savedRule, options, open, onOpenChange, onChange, onRemove } = props;
  const field = findField(fields, savedRule.attributeId);
  const rule = field ? normalizeBooleanViewRule(savedRule, field.type) : savedRule;
  const itemLabel = useCollectionItemLabel();
  const label = field?.label ?? rule.attributeId;
  const boolean = field?.type.kind === "boolean";
  return (
    // biome-ignore lint/a11y/useSemanticElements: Toolbar criteria are a named group of actions, outside the filter form.
    <div role="group" aria-label={`${label} filter`} className="pstdio-filter-pill">
      <span className="pstdio-filter-pill-subject">
        {boolean && typeof rule.value === "boolean" ? itemLabel : label}
      </span>
      {field ? (
        <>
          <ConditionSelect
            field={field}
            rule={rule}
            variant="filter-condition"
            onChange={onChange}
            open={boolean ? open : undefined}
            onOpenChange={boolean ? onOpenChange : undefined}
          />
          <RuleValueControl
            field={field}
            rule={rule}
            options={options}
            variant="filter-segment"
            open={open}
            onOpenChange={onOpenChange}
            onChange={(value) => onChange(selectRuleValues(field, rule, value))}
          />
        </>
      ) : (
        <span className="pstdio-filter-caption">Unavailable field</span>
      )}
      <Button
        aria-label={`Remove ${label} filter`}
        data-variant="ghost"
        data-size="xs"
        data-icon-button=""
        onClick={onRemove}
      >
        <X size={14} aria-hidden />
      </Button>
    </div>
  );
};
