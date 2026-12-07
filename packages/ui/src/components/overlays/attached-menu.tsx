import type { ComponentPropsWithRef } from "react";
import "./attached-panels.css";

export type AttachedMenuProps = ComponentPropsWithRef<"aside">;

export const AttachedMenu = ({ className, ...props }: AttachedMenuProps) => (
  <aside {...props} className={className ? `pstdio-attached-menu ${className}` : "pstdio-attached-menu"} />
);
