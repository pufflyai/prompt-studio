import type { ViewFilterRule } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { useLayoutEffect, useRef, useState } from "react";
import { getIconComponent } from "@/components/primitives/icon-options";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { ListRow } from "../list-row/list-row";
import { MenuSelectionCheck } from "../overlays/menu-selection-check";
import { FilterValuePanel } from "./filter-value-panel";
import { RuleSelect } from "./rule-select";
import { DateBubbleValue, ScalarValueEditor } from "./scalar-filter-value";

export interface RuleValueOption {
  value: string;
  label: string;
  count?: number;
  icon?: string | null;
  color?: string;
}

export interface RuleValueProps {
  field: AttributeDescriptor;
  rule: ViewFilterRule;
  options: RuleValueOption[];
  onChange: (value: ViewFilterRule["value"]) => void;
  variant?: "subtle" | "filter-segment";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const valueKind = (field: AttributeDescriptor, rule: ViewFilterRule) => {
  if (rule.condition === "is-empty" || rule.condition === "is-not-empty")
    return ["enum", "enum-multi", "user"].includes(field.type.kind) ? "options" : "none";
  if (Array.isArray(rule.value)) return "options";
  if (field.type.kind === "boolean") return "boolean";
  if (field.type.kind === "number") return "number";
  if (field.type.kind === "date") return "day";
  if (field.type.kind === "string") return "text";
  return "options";
};

const toggle = (values: string[], value: string) =>
  values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];

const withSavedOptions = (options: RuleValueOption[], rule: ViewFilterRule) => [
  ...options,
  ...listValue(rule)
    .filter((value) => !options.some((option) => option.value === value))
    .map<RuleValueOption>((value) => ({ value, label: value })),
];

const listValue = (rule: ViewFilterRule) => (Array.isArray(rule.value) ? rule.value : []);

const NumberValue = (props: RuleValueProps & { width?: string }) => {
  const { rule, onChange, width } = props;
  return (
    <Input
      aria-label="Value"
      type="number"
      className={props.variant === "filter-segment" ? "pstdio-filter-value-input" : undefined}
      data-size="xs"
      style={{ width }}
      value={typeof rule.value === "number" ? String(rule.value) : ""}
      onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
    />
  );
};

const TextValue = (props: RuleValueProps & { width?: string }) => {
  const { rule, onChange, width } = props;
  return (
    <Input
      aria-label="Value"
      data-size="xs"
      style={{ width }}
      value={typeof rule.value === "string" ? rule.value : ""}
      onChange={(event) => onChange(event.target.value)}
    />
  );
};

const TextBubbleValue = (props: RuleValueProps) => {
  const value = typeof props.rule.value === "string" ? props.rule.value : "";
  const [localOpen, setLocalOpen] = useState(false);
  const open = props.open ?? localOpen;
  const setOpen = props.onOpenChange ?? setLocalOpen;
  const field = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLButtonElement>(null);
  const original = useRef(value);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (open) {
      field.current?.focus();
      field.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      preview.current?.focus();
    }
  }, [open]);

  return open ? (
    <Input
      ref={field}
      aria-label="Value"
      size={Math.min(24, Math.max(6, value.length + 1))}
      data-size="xs"
      className="pstdio-filter-value-input"
      placeholder="Value…"
      value={value}
      onFocus={() => {
        original.current = value;
      }}
      onChange={(event) => props.onChange(event.target.value)}
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || (event.key !== "Escape" && event.key !== "Enter")) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") props.onChange(original.current);
        restoreFocus.current = true;
        setOpen(false);
      }}
    />
  ) : (
    <Button
      ref={preview}
      aria-label="Edit filter value"
      data-size="xs"
      data-variant="ghost"
      className="pstdio-filter-segment"
      onClick={() => setOpen(true)}
    >
      {value || "Value…"}
    </Button>
  );
};

/** The value control inside a rule row. */
export const RuleValueControl = (props: RuleValueProps) => {
  const { field, rule, options: suppliedOptions, onChange } = props;
  const options = withSavedOptions(suppliedOptions, rule);
  const kind = valueKind(field, rule);
  if (kind === "none") return null;
  if (kind === "boolean")
    return (
      <span
        className={props.variant === "filter-segment" ? "pstdio-filter-caption" : "pstdio-filter-label"}
        style={{ paddingInline: "var(--pstdio-space-xs)", fontWeight: 500 }}
      >
        {field.label}
      </span>
    );
  if (kind === "number") return <NumberValue {...props} width="9rem" />;
  if (kind === "text")
    return props.variant === "filter-segment" ? <TextBubbleValue {...props} /> : <TextValue {...props} width="9rem" />;
  if (kind === "day") return <DateBubbleValue {...props} />;
  const selectedLabel = rule.condition === "is-empty" || rule.condition === "is-not-empty" ? "Empty" : undefined;
  const allValuesLabel =
    rule.condition === "has-all-of"
      ? `all of ${options
          .filter((option) => listValue(rule).includes(option.value))
          .map((option) => option.label)
          .join(", ")}`
      : selectedLabel;
  return (
    <RuleSelect
      aria-label="Values"
      selectedLabel={allValuesLabel}
      multiple
      variant={props.variant}
      width={props.variant === "filter-segment" ? undefined : "9rem"}
      open={props.open}
      onOpenChange={props.onOpenChange}
      options={options.map((option) => ({
        ...option,
        icon: option.icon ? getIconComponent(option.icon) : undefined,
        iconColor: option.color ? `${option.color}.500` : undefined,
      }))}
      value={listValue(rule)}
      onSelect={(value) => onChange(toggle(listValue(rule), value))}
    />
  );
};

const OptionChecklist = (props: RuleValueProps) => {
  const { rule, options: suppliedOptions, onChange } = props;
  const options = withSavedOptions(suppliedOptions, rule);
  const selected = listValue(rule);

  return (
    <div className="pstdio-stack" style={{ gap: 0, flex: "1", minHeight: 0 }}>
      <ScrollArea viewportProps={{ style: { overscrollBehavior: "contain" } }} style={{ flex: 1, minHeight: 0 }}>
        {options.map((option) => {
          const checked = selected.includes(option.value);
          const Icon = option.icon ? getIconComponent(option.icon) : undefined;
          return (
            <ListRow
              key={option.value}
              id={option.value}
              role="checkbox"
              aria-label={option.label}
              aria-checked={checked}
              variant="compact"
              label={
                <div className="pstdio-row" style={{ minWidth: 0, gap: "var(--pstdio-space-md)" }}>
                  {Icon ? (
                    <span
                      className="pstdio-filter-option-icon"
                      style={{ color: semanticUiColor(option.color ? `${option.color}.500` : "fg.muted") }}
                      aria-hidden
                    >
                      <Icon />
                    </span>
                  ) : null}
                  <span className="pstdio-filter-label pstdio-filter-select-label">{option.label}</span>
                </div>
              }
              endContent={
                <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
                  {option.count !== undefined ? (
                    <span className="pstdio-filter-option-count">{option.count}</span>
                  ) : null}
                  <MenuSelectionCheck selected={checked} />
                </div>
              }
              onActivate={() => onChange(toggle(selected, option.value))}
            />
          );
        })}
      </ScrollArea>
    </div>
  );
};

/** The value control inside the rule editor and the quick picker. */
export const RuleValueEditor = (props: RuleValueProps) => {
  const { field, rule } = props;
  const kind = valueKind(field, rule);
  if (kind === "none") return null;
  if (kind === "boolean")
    return (
      <FilterValuePanel>
        <span className="pstdio-filter-label" style={{ fontWeight: 500 }}>
          {field.label}
        </span>
      </FilterValuePanel>
    );
  if (kind === "options")
    return (
      <FilterValuePanel>
        <OptionChecklist {...props} />
      </FilterValuePanel>
    );
  return <ScalarValueEditor {...props} />;
};
