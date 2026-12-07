import {
  SegmentedControlIndicator,
  SegmentedControlItem,
  SegmentedControl as Selection,
} from "@ui-sdk/react/segmented-control";
import type { ComponentPropsWithRef } from "react";
import "./segmented-control.css";

export interface SegmentedControlOption {
  value: string;
  label: string;
}

export interface SegmentedControlProps extends Omit<ComponentPropsWithRef<"div">, "onChange" | "defaultValue"> {
  options: SegmentedControlOption[];
  value: string;
  onValueChange: (value: string) => void;
  size?: "xs" | "sm";
  disabled?: boolean;
}

export const SegmentedControl = (props: SegmentedControlProps) => {
  const { options, value, onValueChange, disabled, size = "sm", className, ...rest } = props;
  return (
    <Selection
      {...rest}
      className={className ? `pstdio-segmented-control ${className}` : "pstdio-segmented-control"}
      data-size={size}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SegmentedControlIndicator />
      {options.map((option) => (
        <SegmentedControlItem key={option.value} value={option.value}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </Selection>
  );
};
