import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";
import { Spinner } from "./spinner";

export const BusyButton = ({
  busy,
  busyLabel,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  children?: ReactNode;
  busy?: boolean;
  busyLabel?: ReactNode;
}) => (
  <Button {...props} aria-busy={busy || undefined} disabled={disabled || busy}>
    {busy && <Spinner aria-hidden="true" />}
    {busy && busyLabel ? busyLabel : children}
  </Button>
);
