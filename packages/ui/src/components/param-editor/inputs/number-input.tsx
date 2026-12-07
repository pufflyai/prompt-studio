import type { NumberInputValueChangeDetails, SliderValueChangeDetails } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import { NumberInputField, NumberInputRoot } from "@/components/primitives/number-input";
import { Slider } from "@/components/primitives/slider";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { NumberEditingInput } from "./number-editing-input";

export interface NumberInputProps {
  id: string;
  defaultValue: number;
  name: string;
  step?: number;
  min?: number;
  max?: number;
  onChange: (id: string, value: number) => void;
  /** Opt into immediate preview and one onChange per completed gesture. No debounce applies. */
  onPreview?: (value: number, interaction: "input" | "slider") => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  mixed?: boolean;
  unit?: string;
  description: string;
  changeDelay?: number;
  readOnly?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  hideSlider?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const NumberInput = (props: NumberInputProps) =>
  props.onPreview ? <NumberEditingInput {...props} /> : <NumberFormInput {...props} />;

const NumberFormInput = (props: NumberInputProps) => {
  const {
    id,
    defaultValue,
    name,
    step = 1,
    min,
    max,
    onChange,
    description,
    readOnly,
    disabled,
    hideLabel = false,
    hideSlider = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const isRange = min !== undefined && max !== undefined;
  const showSlider = isRange && !hideSlider;
  const useFullWidthLayout = fullWidth && !showSlider;
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<number | null>(null);

  const scheduleChange = (nextValue: number) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (props.changeDelay === 0) {
      pendingRef.current = null;
      onChange(id, nextValue);
      return;
    }
    pendingRef.current = nextValue;
    timeoutRef.current = setTimeout(() => {
      pendingRef.current = null;
      onChange(id, nextValue);
    }, props.changeDelay ?? 540);
  };
  const flushChange = () => {
    if (pendingRef.current === null) return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    const nextValue = pendingRef.current;
    pendingRef.current = null;
    onChange(id, nextValue);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue>{value}</ParamEditorReadOnlyValue>;

    if (fullWidth) {
      return (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {valueElement}
        </div>
      );
    }

    return (
      <div>
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {valueElement}
        </div>
      </div>
    );
  }

  return (
    <div>
      {useFullWidthLayout ? (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          <NumberInputRoot
            disabled={disabled || readOnly}
            width="100%"
            size={size}
            value={`${value}`}
            step={step}
            min={min}
            max={max}
            onValueChange={(details: NumberInputValueChangeDetails) => {
              const next = Number.isNaN(details.valueAsNumber) ? (min ?? 0) : details.valueAsNumber;
              setValue(next);
              scheduleChange(next);
            }}
          >
            <NumberInputField
              className="nodrag"
              aria-label={name}
              readOnly={readOnly}
              placeholder={hideLabel ? name : undefined}
              onBlur={flushChange}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          </NumberInputRoot>
        </div>
      ) : (
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          <NumberInputRoot
            disabled={disabled || readOnly}
            width="5rem"
            size={size}
            value={`${value}`}
            step={step}
            min={min}
            max={max}
            onValueChange={(details: NumberInputValueChangeDetails) => {
              const next = Number.isNaN(details.valueAsNumber) ? (min ?? 0) : details.valueAsNumber;
              setValue(next);
              scheduleChange(next);
            }}
          >
            <NumberInputField
              className="nodrag"
              aria-label={name}
              readOnly={readOnly}
              placeholder={hideLabel ? name : undefined}
              onBlur={flushChange}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          </NumberInputRoot>
        </div>
      )}
      {showSlider && (
        <Slider
          disabled={disabled || readOnly}
          value={[value]}
          step={step}
          min={min}
          max={max}
          onValueChange={(details: SliderValueChangeDetails) => {
            setValue(details.value[0]);
          }}
          onValueChangeEnd={(details: SliderValueChangeDetails) => {
            onChange(id, details.value[0]);
          }}
        />
      )}
    </div>
  );
};
