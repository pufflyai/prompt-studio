import type { ComponentPropsWithRef } from "react";
import "./content-placeholder.css";

export type ContentPlaceholderProps = ComponentPropsWithRef<"div">;

export const contentPlaceholderBackgroundImage = `url("data:image/svg+xml,%3Csvg width='6' height='6' viewBox='0 0 6 6' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='%239C92AC' fill-opacity='0.2' fillRule='evenodd'%3E%3Cpath d='M5 0h1L0 6V5zM6 5v1H5z'/%3E%3C/g%3E%3C/svg%3E")`;

export const ContentPlaceholder = ({ className, style, ...props }: ContentPlaceholderProps) => (
  <div
    {...props}
    className={["pstdio-content-placeholder", className].filter(Boolean).join(" ")}
    style={{ backgroundImage: contentPlaceholderBackgroundImage, ...style }}
  />
);

export const Label = (props: ComponentPropsWithRef<"p">) => (
  <div className="pstdio-content-placeholder-label">
    <p {...props} />
  </div>
);
