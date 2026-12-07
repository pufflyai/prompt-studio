import { createToaster, type ToastOptions } from "@ui-sdk/react/toast";
import type { ReactNode } from "react";

export const createUiToaster = () => {
  const toast = createToaster({ duration: 10_000 });
  return Object.assign(toast, {
    /** @deprecated Call the toaster directly. */
    create: (options: ToastOptions<ReactNode>) => toast(options),
  });
};
