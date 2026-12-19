import { Box, Flex, type NumberInputValueChangeDetails, type SliderValueChangeDetails } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import { NumberInputField, NumberInputRoot } from "@/components/primitives/number-input";
import { Slider } from "@/components/primitives/slider";
import type { SettingsControlProps } from "../../settings/settings-list";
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
  controlProps?: SettingsControlProps;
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
  const placeholder = hideLabel ? name : undefined;
  // Keep the number input's own id so the stepper can find its input.
  const inputLabel = props.controlProps
    ? {
        "aria-labelledby": props.controlProps["aria-labelledby"],
        "aria-describedby": props.controlProps["aria-describedby"],
      }
    : { "aria-label": name };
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
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
          )}
          {valueElement}
        </Box>
      );
    }

    return (
      <Box>
        <Flex alignItems="center" justifyContent="space-between" minHeight="2rem" gap="xs">
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {valueElement}
        </Flex>
      </Box>
    );
  }

  return (
    <Box>
      {useFullWidthLayout ? (
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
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
              {...inputLabel}
              readOnly={readOnly}
              placeholder={placeholder}
              onBlur={flushChange}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          </NumberInputRoot>
        </Box>
      ) : (
        <Flex alignItems="center" justifyContent="space-between" minHeight="2rem" gap="xs">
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
              {...inputLabel}
              readOnly={readOnly}
              placeholder={placeholder}
              onBlur={flushChange}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          </NumberInputRoot>
        </Flex>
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
    </Box>
  );
};
