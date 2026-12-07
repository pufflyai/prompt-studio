import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { Slider } from "@/components/primitives/slider";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import type { RangeValue } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { formatUnitValue } from "./numeric-value";
import { normalizeRange } from "./range-value";
import { SliderMarks } from "./slider-marks";

interface RangeInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: RangeValue;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  markerCount?: number;
  onChange: (id: string, value: RangeValue) => void;
  readOnly?: boolean;
  fullWidth?: boolean;
  presentation?: "stacked" | "horizontal";
}

export const RangeInput = (props: RangeInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    min,
    max,
    step = 1,
    unit,
    markerCount,
    onChange,
    readOnly,
    fullWidth,
    presentation = "stacked",
  } = props;

  const { popover, contentRef } = useScopedPopover();
  const [value, setValue] = useState<RangeValue>(() => normalizeRange(defaultValue, min, max, step));

  useEffect(() => {
    setValue(normalizeRange(defaultValue, min, max, step));
  }, [defaultValue, min, max, step]);

  const label = `${formatUnitValue(value[0], unit)} – ${formatUnitValue(value[1], unit)}`;
  const horizontal = presentation === "horizontal";

  if (readOnly) {
    if (horizontal) {
      return <ParamEditorReadOnlyValue>{label}</ParamEditorReadOnlyValue>;
    }

    return (
      <ParamEditorControlItem name={name} description={description} fullWidth={fullWidth}>
        <ParamEditorReadOnlyValue>{label}</ParamEditorReadOnlyValue>
      </ParamEditorControlItem>
    );
  }

  const trailing = (
    <span style={{ fontSize: "var(--pstdio-font-label)", color: "var(--ui-muted-foreground)", whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
  const slider = (
    <div>
      <Slider
        aria-label={[`${name} minimum`, `${name} maximum`]}
        size="sm"
        value={value}
        min={min}
        max={max}
        step={step}
        onValueChange={(details) => setValue(normalizeRange(details.value as RangeValue, min, max, step))}
        onValueChangeEnd={(details) => {
          const next = normalizeRange(details.value as RangeValue, min, max, step);
          setValue(next);
          onChange(id, next);
        }}
      />
      <SliderMarks count={markerCount} />
    </div>
  );

  if (horizontal) {
    return (
      <Popover {...popover}>
        <PopoverTrigger aria-label={`${name}: ${label}`} render={<Button data-size="xs" data-variant="ghost" />}>
          {label}
          <ChevronDown size={14} aria-hidden />
        </PopoverTrigger>
        <PopoverContent
          ref={contentRef}
          aria-label={name}
          align="start"
          sideOffset={4}
          className="pstdio-stack"
          style={{ width: "15rem", gap: "var(--pstdio-space-md)", background: "var(--ui-background)" }}
        >
          <div className="pstdio-row" style={{ justifyContent: "space-between", gap: "var(--pstdio-space-md)" }}>
            <span style={{ fontSize: "var(--pstdio-font-label)", fontWeight: 500 }}>{name}</span>
            {trailing}
          </div>
          {slider}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <ParamEditorControlItem name={name} description={description} orientation="stacked" labelTrailing={trailing}>
      {slider}
    </ParamEditorControlItem>
  );
};
