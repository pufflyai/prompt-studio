import { createContext, useState } from "react";

// View visibility belongs to the presentation, including host-owned popovers.
export const ViewActivityContext = createContext(true);

// A divider preview may paint a retained view while it remains inert and inactive.
export const ViewPreviewContext = createContext(false);

export const usePanelResizePreview = (active: boolean) => {
  const [previewing, setPreviewing] = useState(false);
  return {
    previewing: active && previewing,
    beginPreview: (prepare?: () => (() => void) | undefined) => {
      const stop = prepare?.();
      setPreviewing(true);
      return () => {
        stop?.();
        setPreviewing(false);
      };
    },
  };
};
