import { Box, Flex, type NumberInputValueChangeDetails, type SliderValueChangeDetails } from "@chakra-ui/react";
import { NumberInputField, NumberInputRoot } from "@/components/primitives/number-input";
import { Slider } from "@/components/primitives/slider";
import type { SettingsControlProps } from "../../settings/settings-list";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { NumberEditingInput } from "./number-editing-input";
import { useNumberForm } from "./number-form";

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
  /** Each complete value on the way to the one `onChange` reports. Undefined when it ended unchanged. */
  onDraft?: (value: number | undefined) => void;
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
  const isRange = min !== undefined && max !== undefined;
  const showSlider = isRange && !hideSlider;
  const useFullWidthLayout = fullWidth && !showSlider;
  // Dense rows keep the slider beside its number, so every control is one line high.
  const inline = showSlider && size === "xs";
  const form = useNumberForm({
    value: defaultValue,
    min,
    max,
    delay: props.changeDelay ?? 540,
    onCommit: (value) => onChange(id, value),
    onDraft: props.onDraft,
  });

  if (readOnly) {
    return (
      <ParamEditorControlItem name={name} description={description} hideLabel={hideLabel} fullWidth={fullWidth}>
        <ParamEditorReadOnlyValue>{defaultValue}</ParamEditorReadOnlyValue>
      </ParamEditorControlItem>
    );
  }

  const field = (
    <NumberInputRoot
      disabled={disabled || readOnly}
      width={useFullWidthLayout ? "100%" : "5rem"}
      size={size}
      value={form.text}
      step={step}
      min={min}
      max={max}
      onValueChange={(details: NumberInputValueChangeDetails) => form.change(details.value, details.valueAsNumber)}
    >
      <NumberInputField
        className="nodrag"
        {...inputLabel}
        readOnly={readOnly}
        placeholder={placeholder}
        onFocus={form.focus}
        onBlur={form.blur}
        onKeyUp={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
      />
    </NumberInputRoot>
  );

  const slider = (
    <Slider
      flex="1"
      minW="0"
      disabled={disabled || readOnly}
      value={[form.number]}
      step={step}
      min={min}
      max={max}
      onValueChange={(details: SliderValueChangeDetails) => form.slide(details.value[0])}
      onValueChangeEnd={(details: SliderValueChangeDetails) => form.commit(details.value[0])}
    />
  );

  return (
    <Box>
      {useFullWidthLayout ? (
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
          )}
          {field}
        </Box>
      ) : (
        <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {inline ? (
            <Flex alignItems="center" gap="sm" flex="1" maxW="11rem">
              {slider}
              {field}
            </Flex>
          ) : (
            field
          )}
        </Flex>
      )}
      {showSlider && !inline && slider}
    </Box>
  );
};
