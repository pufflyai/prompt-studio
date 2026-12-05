import type { WorkbenchCore } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { useWorkbenchStore } from "../shared/use-workbench-store";

const icons = { left: "PanelLeft", right: "PanelRight", top: "PanelTop", bottom: "PanelBottom" } as const;

export const usePanelPositionIcons = (workbench: WorkbenchCore) => {
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement);
  const arrangement = resolveArrangement(saved);
  const floating = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode() === "floating");
  return {
    main: "LayoutTemplate",
    side: floating ? "PictureInPicture2" : icons[arrangement.side],
    secondary: icons[arrangement.secondary],
  };
};
