import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { ListFilter, X } from "lucide-react";
import { useRef, useState } from "react";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { AdvancedFilterMenu } from "./advanced-filter-menu";
import { useCollectionItemLabel } from "./collection-item-label";
import { findField } from "./collection-view-fields";
import { pillConditionLabel, ruleValueLabel } from "./collection-view-labels";
import type { RuleValueOption } from "./filter-rule-value";
import { ViewBarPopover } from "./view-bar-popover";

interface AdvancedFilterPillProps {
  group: ViewFilterGroup;
  fields: AttributeDescriptor[];
  optionsFor: (field: AttributeDescriptor) => RuleValueOption[];
  onChange: (group: ViewFilterGroup) => void;
  onRemove: () => void;
}

export const AdvancedFilterPill = (props: AdvancedFilterPillProps) => {
  const { group, fields, optionsFor, onChange, onRemove } = props;
  const [open, setOpen] = useState(group.rules.length === 0);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const itemLabel = useCollectionItemLabel();
  const summary = group.rules
    .map((rule) => {
      const field = findField(fields, rule.attributeId);
      const subject =
        field?.type.kind === "boolean" && typeof rule.value === "boolean"
          ? itemLabel
          : (field?.label ?? rule.attributeId);
      return [subject, pillConditionLabel(rule, field), ruleValueLabel(rule, field)].filter(Boolean).join(" ");
    })
    .join(group.conjunction === "and" ? " and " : " or ");
  return (
    // biome-ignore lint/a11y/useSemanticElements: Toolbar criteria are a named group of actions, outside the filter form.
    <div role="group" aria-label="Advanced filter" className="pstdio-filter-pill">
      <Button
        ref={anchorRef}
        aria-label="Edit advanced filter"
        data-variant="ghost"
        data-size="xs"
        className="pstdio-filter-segment"
        onClick={() => setOpen(!open)}
      >
        <ListFilter size={14} aria-hidden />
        {summary || "Advanced filter"}
      </Button>
      <Button
        aria-label="Remove advanced filter"
        data-variant="ghost"
        data-size="xs"
        data-icon-button=""
        onClick={onRemove}
      >
        <X size={14} aria-hidden />
      </Button>
      <ViewBarPopover
        label="Advanced filter"
        open={open}
        onOpenChange={setOpen}
        anchorRef={anchorRef}
        width="40rem"
        testId="advanced-filter-popover"
      >
        <AdvancedFilterMenu fields={fields} filter={group} optionsFor={optionsFor} onChange={onChange} />
      </ViewBarPopover>
    </div>
  );
};
