import { Input } from "@ui-sdk/react/input";
import { useRef } from "react";
import { ActionErrorSlot } from "@/components/primitives/action-error-slot";
import { AlertMessage } from "@/components/primitives/alert";
import { Slider } from "@/components/primitives/slider";
import { ParamEditorLabel } from "../param-editor-label";
import { useNumberEditing } from "./number-editing";
import type { NumberInputProps } from "./number-input";

export const NumberEditingInput = (props: NumberInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    mixed,
    min,
    max,
    step = 1,
    unit,
    onChange,
    onPreview,
    onCancel,
    readOnly,
    disabled,
    hideLabel,
    hideSlider,
    size = "sm",
  } = props;
  const input = useNumberEditing({
    value: defaultValue,
    mixed,
    min,
    max,
    step,
    onPreview: (value, interaction) => onPreview?.(value, interaction),
    onCommit: (value) => onChange(id, value),
    onCancel: () => onCancel?.(),
  });
  const cancelledSlider = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const editable = !disabled && !readOnly;
  const label = unit ? `${name} (${unit})` : name;
  return (
    <div
      className="pstdio-stack"
      style={{ gap: "var(--pstdio-space-md)", minWidth: 0, width: "100%", position: "relative" }}
    >
      <div
        className="pstdio-row"
        style={{ justifyContent: "space-between", gap: "var(--pstdio-space-md)", minWidth: 0 }}
      >
        {!hideLabel && <ParamEditorLabel name={label} description={description} />}
        <Input
          id={id}
          aria-label={label}
          data-size={size}
          style={{ width: hideLabel ? "100%" : "5rem", flexShrink: 0 }}
          type="number"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          readOnly={readOnly}
          value={input.value}
          placeholder={mixed ? "Mixed" : undefined}
          aria-invalid={input.invalid || Boolean(input.error)}
          onFocus={input.focus}
          onChange={(event) => {
            if (editable) input.change(event.target.value);
          }}
          onBlur={(event) => {
            input.blur();
            if (editable && !feedback.current?.contains(event.relatedTarget)) void input.commit();
          }}
          onKeyDown={(event) => {
            if (!editable || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              input.cancel();
            }
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </div>
      {!hideSlider && min !== undefined && max !== undefined && (
        <div style={{ paddingInline: "var(--pstdio-space-md)" }}>
          <Slider
            aria-label={[label]}
            min={min}
            max={max}
            step={step}
            disabled={!editable}
            value={[input.value === "" ? min : Number(input.value)]}
            onPointerDownCapture={() => {
              cancelledSlider.current = false;
            }}
            onValueChange={({ value }) => {
              if (editable && !cancelledSlider.current) input.change(String(value[0]), "slider");
            }}
            onValueChangeEnd={() => {
              if (editable && !cancelledSlider.current) void input.commit();
            }}
            onPointerCancel={() => {
              cancelledSlider.current = true;
              input.cancel();
            }}
            onKeyDownCapture={(event) => {
              if (!editable || event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                cancelledSlider.current = true;
                input.cancel();
              } else cancelledSlider.current = false;
            }}
          />
        </div>
      )}
      {(input.invalid || input.error) && (
        <ActionErrorSlot edge="below">
          <div ref={feedback}>
            <AlertMessage status="error" compact>
              {input.invalid ? `Enter a valid value${unit ? ` in ${unit}` : ""}.` : input.error}
            </AlertMessage>
          </div>
        </ActionErrorSlot>
      )}
    </div>
  );
};
