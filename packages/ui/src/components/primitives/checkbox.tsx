import { CheckboxIndicator, type CheckedState, Checkbox as SdkCheckbox } from "@ui-sdk/react/checkbox";
import { Check, Minus } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import "./checkbox.css";

export interface CheckboxProps
  extends Omit<ComponentProps<typeof SdkCheckbox>, "className" | "children" | "onCheckedChange"> {
  className?: string;
  children?: ReactNode;
  icon?: ReactNode;
  size?: "xs" | "sm" | "md" | "lg";
  onCheckedChange?: (details: { checked: CheckedState }) => void;
}

export const Checkbox = (props: CheckboxProps) => {
  const { children, className, size = "md", icon, onCheckedChange, ...rest } = props;
  return (
    <SdkCheckbox
      {...rest}
      className={["pstdio-checkbox-field", className].filter(Boolean).join(" ")}
      data-size={size}
      onCheckedChange={(checked) => onCheckedChange?.({ checked })}
    >
      <span className="pstdio-checkbox-mark" aria-hidden>
        <CheckboxIndicator>
          {({ indeterminate }) => icon ?? (indeterminate ? <Minus strokeWidth={3} /> : <Check strokeWidth={3} />)}
        </CheckboxIndicator>
      </span>
      {children != null && <span className="pstdio-checkbox-label">{children}</span>}
    </SdkCheckbox>
  );
};
