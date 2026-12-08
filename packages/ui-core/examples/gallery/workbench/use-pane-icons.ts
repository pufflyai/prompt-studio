import { useWorkbenchDockPositions } from "@pstdio/ui-core/workbench";
import { LayoutTemplate, PanelBottom, PanelLeft, PanelRight, PanelTop, PictureInPicture2 } from "lucide-react";

const edgeIcons = {
  left: PanelLeft,
  right: PanelRight,
  bottom: PanelBottom,
  top: PanelTop,
  floating: PictureInPicture2,
};
export const usePaneIcons = () => {
  const edges = useWorkbenchDockPositions();
  return {
    main: LayoutTemplate,
    navigation: edgeIcons[edges.navigation],
    side: edgeIcons[edges.side],
    bottom: edgeIcons[edges.bottom],
  };
};
