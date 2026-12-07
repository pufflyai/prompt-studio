import { Slider as SdkSlider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import type { ComponentProps, ReactNode } from "react";
import "./slider.css";

export interface SliderValueChangeDetails {
  value: number[];
}

export interface SliderProps
  extends Omit<
    ComponentProps<typeof SdkSlider<number[]>>,
    "aria-label" | "aria-labelledby" | "children" | "onValueChange" | "onValueCommit"
  > {
  "aria-label"?: string[];
  "aria-labelledby"?: string[];
  children?: ReactNode;
  size?: "xs" | "sm" | "md" | "lg";
  onValueChange?: (details: SliderValueChangeDetails) => void;
  onValueChangeEnd?: (details: SliderValueChangeDetails) => void;
}

export const Slider = (props: SliderProps) => {
  const {
    "aria-label": labels,
    "aria-labelledby": labelledBy,
    children,
    className,
    defaultValue,
    min = 0,
    onValueChange,
    onValueChangeEnd,
    size = "sm",
    value,
    ...rest
  } = props;
  const initialValue = defaultValue ?? [min];
  const thumbCount = (value ?? initialValue).length;

  return (
    <SdkSlider
      {...rest}
      className={["pstdio-slider", className].filter(Boolean).join(" ")}
      data-size={size}
      value={value}
      defaultValue={initialValue}
      min={min}
      onValueChange={(next) => onValueChange?.({ value: next })}
      onValueCommit={(next) => onValueChangeEnd?.({ value: next })}
    >
      <SliderControl>
        <SliderTrack>
          <SliderIndicator />
          {Array.from({ length: thumbCount }, (_, index) => (
            <SliderThumb key={index} index={index} aria-label={labels?.[index]} aria-labelledby={labelledBy?.[index]} />
          ))}
        </SliderTrack>
      </SliderControl>
      {children}
    </SdkSlider>
  );
};
