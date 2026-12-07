import { Switch as SdkSwitch, SwitchThumb } from "@ui-sdk/react/switch";
import type { ComponentProps, ReactNode } from "react";
import "./switch.css";

export interface SwitchProps
  extends Omit<ComponentProps<typeof SdkSwitch>, "className" | "children" | "onCheckedChange"> {
  className?: string;
  children?: ReactNode;
  size?: "xs" | "sm" | "md" | "lg";
  onCheckedChange?: (details: { checked: boolean }) => void;
  trackLabel?: { on: ReactNode; off: ReactNode };
  thumbLabel?: { on: ReactNode; off: ReactNode };
}

export const Switch = (props: SwitchProps) => {
  const { children, className, size = "md", trackLabel, thumbLabel, onCheckedChange, ...rest } = props;
  return (
    <SdkSwitch
      {...rest}
      className={["pstdio-switch-field", className].filter(Boolean).join(" ")}
      data-size={size}
      onCheckedChange={(checked) => onCheckedChange?.({ checked })}
    >
      {({ checked }) => (
        <>
          <span className="pstdio-switch-track" aria-hidden>
            <SwitchThumb>{thumbLabel?.[checked ? "on" : "off"]}</SwitchThumb>
            {trackLabel ? (
              <span className="pstdio-switch-track-label">{trackLabel[checked ? "on" : "off"]}</span>
            ) : null}
          </span>
          {children != null && <span className="pstdio-switch-label">{children}</span>}
        </>
      )}
    </SdkSwitch>
  );
};
