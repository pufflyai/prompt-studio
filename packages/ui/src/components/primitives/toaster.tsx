import { ToastRegion } from "@ui-sdk/react/toast";
import { createUiToaster } from "@/utils/create-ui-toaster";
import { useUiPortalContainer, useUiScope } from "@/utils/ui-scope";

/** @deprecated Use contextual feedback or the workbench status bar. */
export const toaster = createUiToaster();

/** @deprecated Use contextual feedback or the workbench status bar. */
export const useToaster = () => useUiScope()?.toaster ?? toaster;

/** @deprecated Use contextual feedback or the workbench status bar. */
export const Toaster = () => {
  const scopedToaster = useToaster();
  const container = useUiPortalContainer();

  return <ToastRegion toaster={scopedToaster} container={container} side="top" align="center" />;
};
