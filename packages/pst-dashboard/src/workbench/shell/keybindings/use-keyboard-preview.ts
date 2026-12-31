import { useEffect } from "react";
import type { WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";

/** Match Mod on this platform regardless of which modifier went down first. */
export const useKeyboardPreview = (workbench: WorkbenchCore) => {
  const active = useWorkbenchStore(workbench.activation.store, (state) => state.active);
  useEffect(() => {
    if (!active) return;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const sync = (event: KeyboardEvent) => {
      if (!workbench.activation.isActive()) return;
      workbench.keyboard.setPreview(
        event.altKey && (mac ? event.metaKey : event.ctrlKey) && !event.getModifierState("AltGraph"),
      );
    };
    // Focus can leave for a webview or another window before Alt is released.
    const hide = () => workbench.keyboard.setPreview(false);
    window.addEventListener("keydown", sync, true);
    window.addEventListener("keyup", sync, true);
    window.addEventListener("blur", hide);
    return () => {
      window.removeEventListener("keydown", sync, true);
      window.removeEventListener("keyup", sync, true);
      window.removeEventListener("blur", hide);
      hide();
    };
  }, [workbench, active]);
};
