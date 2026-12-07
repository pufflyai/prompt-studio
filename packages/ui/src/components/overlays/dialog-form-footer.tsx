import type { ComponentPropsWithRef } from "react";
import "./dialog-form-footer.css";

/** The shared dialog footer for a form hosted in its own document, such as a webview. */
export const DialogFormFooter = ({ className, ...props }: ComponentPropsWithRef<"div">) => (
  <div {...props} className={className ? `pstdio-dialog-form-footer ${className}` : "pstdio-dialog-form-footer"} />
);
