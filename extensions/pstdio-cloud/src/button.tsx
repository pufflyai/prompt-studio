import { Button as SdkButton } from "@ui-sdk/react/button";
import { LoaderCircle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

interface ButtonProps extends Omit<ComponentProps<typeof SdkButton>, "children"> {
  children?: ReactNode;
  loading?: boolean;
  size?: "2xs" | "xs" | "sm";
  variant?: "primary" | "outline" | "ghost" | "ghost-static" | "destructive-ghost";
}

export const Button = (props: ButtonProps) => {
  const { variant, size, loading, disabled, children, ...rest } = props;
  const sdkVariant = variant?.startsWith("ghost") || variant === "destructive-ghost" ? "ghost" : "solid";
  return (
    <SdkButton
      data-variant={variant === "outline" ? "outline" : sdkVariant}
      data-cloud-variant={variant}
      data-size={size === "2xs" ? "xs" : size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <LoaderCircle className="cloud-spinner" size={14} aria-hidden />}
      {children}
    </SdkButton>
  );
};
