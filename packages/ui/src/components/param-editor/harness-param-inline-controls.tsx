import type { AgentInfo } from "@pstdio/sdk/resources";
import { Button } from "@ui-sdk/react/button";
import { ChevronDown, Circle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { resolveIconComponent } from "../../utils/resolve-icon-component";
import { SearchableMenu } from "../overlays/searchable-menu";
import { Tooltip } from "../primitives/tooltip";
import { harnessParamOptionColor } from "./harness-param-colors";
import { type HarnessParamValues, resolveHarnessParamText, updateHarnessParamOverride } from "./harness-param-values";
import "./harness-controls.css";

type HarnessParamsInfo = NonNullable<AgentInfo["params"]>;

const HarnessParamOptionIcon = (props: { name?: string }) => {
  if (!props.name) return null;
  const Icon = resolveIconComponent(props.name);
  if (!Icon) return null;
  const color = harnessParamOptionColor(props.name);
  return (
    <span
      className="pstdio-harness-field-icon"
      style={{ color: semanticUiColor(color ? `${color}.500` : "fg.muted") }}
      aria-hidden
    >
      <Icon />
    </span>
  );
};

type HarnessParamDescriptor = HarnessParamsInfo[string];
type SelectHarnessParamDescriptor = Extract<HarnessParamDescriptor, { type: "select" }>;
type BooleanHarnessParamDescriptor = Extract<HarnessParamDescriptor, { type: "boolean" }>;

type ControlSize = "2xs" | "xs" | "sm";

interface HarnessParamInlineControlsProps {
  schema: HarnessParamsInfo | undefined;
  defaults?: HarnessParamValues;
  overrides: HarnessParamValues;
  onOverridesChange: (next: HarnessParamValues) => void;
  disabled?: boolean;
  size?: ControlSize;
}

interface TriggerProps extends ComponentProps<typeof Button> {
  displayLabel: string;
  ariaLabel: string;
  startIcon?: ReactNode;
  showChevron?: boolean;
  size?: ControlSize;
}

const Trigger = (props: TriggerProps) => {
  const { displayLabel, ariaLabel, startIcon, showChevron = false, size = "sm", ...rest } = props;
  return (
    <Button
      className="pstdio-harness-field-trigger"
      data-variant="ghost"
      data-size={size === "2xs" ? "xs" : size}
      aria-label={ariaLabel}
      {...rest}
    >
      {startIcon}
      <span className="pstdio-harness-field-label">{displayLabel}</span>
      {showChevron ? <ChevronDown size={14} aria-hidden /> : null}
    </Button>
  );
};

interface ParamControlProps {
  paramKey: string;
  descriptor: HarnessParamDescriptor;
  defaults: HarnessParamValues | undefined;
  overrides: HarnessParamValues;
  onOverridesChange: (next: HarnessParamValues) => void;
  disabled: boolean;
  size: ControlSize;
}

const BooleanParamControl = (
  props: ParamControlProps & { descriptor: BooleanHarnessParamDescriptor; value: string | boolean | undefined },
) => {
  const { paramKey, descriptor, defaults, overrides, onOverridesChange, disabled, value, size } = props;
  const label = resolveHarnessParamText(paramKey, descriptor.label);
  const booleanValue = value === true;

  return (
    <Tooltip content={label} closeDelay={150}>
      <Trigger
        displayLabel={`${label}: ${booleanValue ? "on" : "off"}`}
        ariaLabel={`${label}: ${booleanValue ? "on" : "off"}`}
        aria-pressed={booleanValue}
        disabled={disabled}
        size={size}
        startIcon={
          <Circle
            size={10}
            fill={booleanValue ? "currentColor" : "transparent"}
            strokeWidth={booleanValue ? 0 : 2}
            aria-hidden
          />
        }
        onClick={() => onOverridesChange(updateHarnessParamOverride(overrides, defaults, paramKey, !booleanValue))}
      />
    </Tooltip>
  );
};

const SelectParamControl = (
  props: ParamControlProps & { descriptor: SelectHarnessParamDescriptor; value: string | boolean | undefined },
) => {
  const { paramKey, descriptor, defaults, overrides, onOverridesChange, disabled, value, size } = props;
  const label = resolveHarnessParamText(paramKey, descriptor.label);
  const selectedValue = typeof value === "string" ? value : descriptor.options[0]?.value;
  const selectedOption = descriptor.options.find((option) => option.value === selectedValue);
  const selectedLabel = selectedOption?.label ?? selectedValue ?? "unset";

  return (
    <SearchableMenu
      trigger={
        <Tooltip content={label} closeDelay={150}>
          <Trigger
            displayLabel={selectedLabel}
            ariaLabel={`${label}: ${selectedLabel}`}
            disabled={disabled}
            size={size}
            startIcon={selectedOption?.icon ? <HarnessParamOptionIcon name={selectedOption.icon} /> : undefined}
            showChevron
          />
        </Tooltip>
      }
      width="12rem"
      positioning={{ placement: "bottom-end" }}
      showSearch={false}
      selection="radio"
      searchPlaceholder={label}
      emptyState={null}
      header={<div className="pstdio-harness-field-menu-label">{label}</div>}
      items={descriptor.options.map((option) => {
        const color = option.icon ? harnessParamOptionColor(option.icon) : undefined;
        return {
          id: option.value,
          label: option.label,
          icon: option.icon ? resolveIconComponent(option.icon) : undefined,
          iconColor: color ? `${color}.500` : undefined,
          isDisabled: disabled,
          isSelected: option.value === selectedValue,
          onSelect: () => onOverridesChange(updateHarnessParamOverride(overrides, defaults, paramKey, option.value)),
        };
      })}
    />
  );
};

const ParamControl = (props: ParamControlProps) => {
  const { paramKey, descriptor, defaults, overrides } = props;
  const value = overrides[paramKey] ?? defaults?.[paramKey] ?? descriptor.defaultValue;

  if (descriptor.type === "boolean") {
    return <BooleanParamControl {...props} descriptor={descriptor} value={value} />;
  }

  return <SelectParamControl {...props} descriptor={descriptor} value={value} />;
};

export const HarnessParamInlineControls = (props: HarnessParamInlineControlsProps) => {
  const { schema, defaults, overrides, onOverridesChange, disabled = false, size = "sm" } = props;
  const entries = Object.entries(schema ?? {}).filter(([, descriptor]) => descriptor.control !== "command");
  if (entries.length === 0) return null;

  return (
    <div
      className="pstdio-flex"
      style={{
        alignItems: "center",
        justifyContent: "flex-end",
        gap: "var(--pstdio-space-xs)",
        minWidth: 0,
        flexWrap: "wrap",
      }}
    >
      {entries.map(([key, descriptor]) => (
        <ParamControl
          key={key}
          paramKey={key}
          descriptor={descriptor}
          defaults={defaults}
          overrides={overrides}
          onOverridesChange={onOverridesChange}
          disabled={disabled}
          size={size}
        />
      ))}
    </div>
  );
};
