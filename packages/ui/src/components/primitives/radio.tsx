import { RadioIndicator, Radio as SdkRadio, RadioGroup as SdkRadioGroup } from "@ui-sdk/react/radio";
import type { ComponentProps, ReactNode } from "react";
import "./radio.css";

export interface RadioProps extends Omit<ComponentProps<typeof SdkRadio>, "className" | "children"> {
  className?: string;
  children?: ReactNode;
}

export const Radio = (props: RadioProps) => {
  const { children, className, ...rest } = props;

  return (
    <SdkRadio {...rest} className={["pstdio-radio-field", className].filter(Boolean).join(" ")}>
      <span className="pstdio-radio-mark" aria-hidden>
        <RadioIndicator />
      </span>
      {children != null && <span className="pstdio-radio-label">{children}</span>}
    </SdkRadio>
  );
};

interface RadioGroupProps extends Omit<ComponentProps<typeof SdkRadioGroup>, "onValueChange"> {
  onValueChange?: (details: { value: string | null }) => void;
}

export const RadioGroup = (props: RadioGroupProps) => {
  const { onValueChange, ...rest } = props;
  return <SdkRadioGroup {...rest} onValueChange={(value) => onValueChange?.({ value })} />;
};
