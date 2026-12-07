import {
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInput as SdkNumberInput,
} from "@ui-sdk/react/number-input";
import { ChevronDown, ChevronUp } from "lucide-react";
import { type ComponentProps, createContext, type FormEvent, type ReactNode, useContext } from "react";
import "./number-input.css";

interface NumberInputValueChange {
  value: string;
  valueAsNumber: number;
}

export interface NumberInputProps
  extends Omit<
    ComponentProps<typeof SdkNumberInput>,
    "children" | "className" | "defaultValue" | "value" | "onValueChange"
  > {
  children?: ReactNode;
  className?: string;
  defaultValue?: string;
  value?: string;
  size?: "2xs" | "xs" | "sm" | "md" | "lg";
  onValueChange?: (details: NumberInputValueChange) => void;
}

const NumberInputBounds = createContext<Pick<NumberInputProps, "min" | "max">>({});

const parseNumericDraft = (value: string) => {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export const NumberInputRoot = (props: NumberInputProps) => {
  const { children, className, defaultValue, value, size = "sm", onValueChange, ...rest } = props;
  const readDraft = (event: FormEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const text = event.target.value;
    onValueChange?.({ value: text, valueAsNumber: parseNumericDraft(text) ?? Number.NaN });
  };
  return (
    <SdkNumberInput
      {...rest}
      className={["pstdio-number-input", className].filter(Boolean).join(" ")}
      data-size={size}
      value={value === undefined ? undefined : parseNumericDraft(value)}
      defaultValue={defaultValue === undefined ? undefined : parseNumericDraft(defaultValue)}
      onValueChange={(changed, details) => {
        if (details.reason === "input-change") return;
        onValueChange?.({ value: changed === null ? "" : String(changed), valueAsNumber: changed ?? Number.NaN });
      }}
    >
      <NumberInputBounds value={{ min: rest.min, max: rest.max }}>
        <NumberInputGroup onChangeCapture={readDraft}>
          {children}
          <div className="pstdio-number-input-steppers">
            <NumberInputIncrement aria-label="Increase value">
              <ChevronUp size={12} aria-hidden />
            </NumberInputIncrement>
            <NumberInputDecrement aria-label="Decrease value">
              <ChevronDown size={12} aria-hidden />
            </NumberInputDecrement>
          </div>
        </NumberInputGroup>
      </NumberInputBounds>
    </SdkNumberInput>
  );
};

export const NumberInputField = (props: Omit<ComponentProps<typeof NumberInputControl>, "render">) => {
  const { min, max } = useContext(NumberInputBounds);
  return (
    <NumberInputControl
      {...props}
      render={(control, state) => (
        <input
          {...control}
          role="spinbutton"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={state.value ?? undefined}
        />
      )}
    />
  );
};
