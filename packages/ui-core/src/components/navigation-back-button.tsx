import { Button } from "@ui-sdk/react/button";
import { ArrowLeft } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

interface NavigationBackButtonProps
  extends Omit<ComponentProps<typeof Button>, "children" | "className" | "aria-label"> {
  label: string;
  shortcut?: ReactNode;
}

export const NavigationBackButton = ({ label, shortcut, ...props }: NavigationBackButtonProps) => (
  <Button {...props} aria-label={label} data-variant="ghost" className="pstdio-navigation-back">
    <ArrowLeft data-pstdio-icon="small" aria-hidden />
    <span>{label}</span>
    {shortcut}
  </Button>
);
