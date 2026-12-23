import { BubbleButton, ResourceContextMenu } from "@pstdio/ui";
import { MessageCircle } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { openSidePanelBubble } from "../../model/controllers/side-panel/side-panel-bubble";
import { runUserAction } from "../../model/shared/run-user-action";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { SidePanelDropTargets } from "./side-panel-drop-targets";
import { useSidePanelPosition } from "./use-side-panel-position";

interface SidePanelBubbleProps {
  workbench: WorkbenchCore;
  buttonRef: RefObject<HTMLButtonElement | null>;
  isOpen: boolean;
  bottom: string;
  icon?: ReactNode;
  onOpen?: () => void | Promise<void>;
}

export const SidePanelBubble = (props: SidePanelBubbleProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, buttonRef, isOpen, bottom, icon, onOpen } = props;
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const position = useSidePanelPosition(workbench, "6");
  return (
    <>
      <SidePanelDropTargets source={buttonRef} alignment={position.dropAlignment} bottom={bottom} surface="bubble" />
      <ResourceContextMenu actions={position.actions}>
        <BubbleButton
          ref={buttonRef}
          isOpen={isOpen}
          aria-label={translate("openSidePanel")}
          tooltip={translate("openSidePanel")}
          aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"
          data-side-panel-bubble-alignment={position.alignment}
          containerProps={{ ...position.frameProps, bottom, w: "fit-content" }}
          {...position.dragProps}
          onClick={(event) => {
            if (position.consumeClick() && event.detail !== 0) {
              event.preventDefault();
              return;
            }
            void runUserAction(workbench, translate("openSidePanel"), () =>
              fullscreen
                ? workbench.commands.executeCommand("workbench.showFullscreenSide")
                : openSidePanelBubble(workbench, onOpen),
            );
          }}
        >
          {icon ?? <MessageCircle size={20} strokeWidth={2} />}
        </BubbleButton>
      </ResourceContextMenu>
    </>
  );
};
