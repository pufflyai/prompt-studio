import { Box, Flex, IconButton, Text } from "@chakra-ui/react";
import {
  AttachedPanel,
  BubblePanel,
  floatingPanelGeometry,
  Header,
  PANEL_HEADER_CONTROL_SIZE,
  ResourceContextMenu,
  Tooltip,
} from "@pstdio/ui";
import { Minimize2, Minus, SquareArrowOutUpRight } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { sidePanelBubblePreferences } from "../../model/controllers/side-panel/side-panel-bubble";
import { WorkbenchFocusRegion } from "../focus/focus-region";

import { PanelHeader } from "../region/panel-header";
import { WorkbenchTabDropTarget } from "../region/tab-drag-context";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { FloatingSidePanelResizeHandle } from "./floating-side-panel-resize-handle";
import { SidePanelBubble } from "./side-panel-bubble";
import { SidePanelDropTargets } from "./side-panel-drop-targets";
import { useFloatingSidePanel } from "./use-floating-side-panel";

interface WorkbenchSidePanelProps {
  workbench: WorkbenchCore;
  contentSlotRef: (node: HTMLDivElement | null) => void;
  bottomOffset?: string;
  header?: ReactNode;
  bubbleIcon?: ReactNode;
  onOpen?: () => void | Promise<void>;
}

const floatingPanelBottom = (bottomOffset: string | undefined) =>
  bottomOffset ? `calc(${bottomOffset} + ${floatingPanelGeometry.inset}px)` : `${floatingPanelGeometry.inset}px`;

const launcherBottom = (bottomOffset: string | undefined) => (bottomOffset ? `calc(${bottomOffset} + 1.5rem)` : "6");

const WorkbenchSidePanelTitle = () => {
  const { t: translate } = useWorkbenchTranslation();
  return (
    <Box flex="1" minW="0">
      <Text textStyle="label/S/medium" color="fg" truncate>
        {translate("sidePanel")}
      </Text>
    </Box>
  );
};

interface WorkbenchSidePanelHeaderProps {
  header?: ReactNode;
}

const WorkbenchSidePanelHeader = (props: WorkbenchSidePanelHeaderProps) => {
  const { header } = props;

  return header ?? <WorkbenchSidePanelTitle />;
};

export const WorkbenchAttachedSidePanel = (props: WorkbenchSidePanelProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, contentSlotRef, header } = props;
  const canFloat = useWorkbenchStore(workbench.modes.store, () => workbench.sidePanel.canFloat());
  const mode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const attached = mode === "attached" && !fullscreen;

  return (
    <WorkbenchFocusRegion workbench={workbench} region="side" h="full" minH="0" minW="0" w="full">
      <AttachedPanel
        data-testid="workbench-side-panel-attached"
        data-workbench-panel="side"
        data-workbench-region="side"
        width="full"
        minWidth="0"
        bg={workbenchBackgrounds.main}
        layerStyle="panel"
        header={
          attached ? (
            <PanelHeader
              workbench={workbench}
              region="side"
              variant="main"
              borderBottomWidth="1px"
              borderColor="border.subtle"
              flexShrink={0}
              gap="sm"
            >
              <WorkbenchSidePanelHeader header={header} />
              {canFloat ? (
                <Tooltip content={translate("floatSidePanel")}>
                  <IconButton
                    size={PANEL_HEADER_CONTROL_SIZE}
                    variant="ghost"
                    aria-label={translate("floatSidePanel")}
                    onClick={() => workbench.shell.setSidePanelPresentation("floating")}
                  >
                    <Minimize2 size={16} />
                  </IconButton>
                </Tooltip>
              ) : null}
            </PanelHeader>
          ) : undefined
        }
      >
        <Flex position="relative" flex="1" minH={0} direction="column">
          <Flex ref={contentSlotRef} flex="1" minH={0} direction="column" />
        </Flex>
        <WorkbenchTabDropTarget region="side" visible={attached} />
      </AttachedPanel>
    </WorkbenchFocusRegion>
  );
};

interface WorkbenchFloatingSidePanelProps extends WorkbenchSidePanelProps {
  available?: boolean;
}

export const useSidePanelLauncherVisible = (workbench: WorkbenchCore, available: boolean) => {
  const mode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state);
  const canFloat = useWorkbenchStore(workbench.modes.store, () => workbench.sidePanel.canFloat());
  const policy = usePanelPolicy(workbench, "side");
  const enabled = useWorkbenchStore(
    workbench.preferences.store,
    () => workbench.preferences.getValue(sidePanelBubblePreferences.visible) !== false,
  );
  return (
    enabled && available && canFloat && policy.canOpen && (fullscreen.active ? !fullscreen.sideOpen : mode === "closed")
  );
};

export const WorkbenchFloatingSidePanel = (props: WorkbenchFloatingSidePanelProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, contentSlotRef, bottomOffset, header, bubbleIcon, onOpen, available = true } = props;
  const mode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state);
  const canFloat = useWorkbenchStore(workbench.modes.store, () => workbench.sidePanel.canFloat());
  const policy = usePanelPolicy(workbench, "side");
  const visible = available && canFloat && (fullscreen.active ? fullscreen.sideOpen : mode === "floating");
  const launcherVisible = useSidePanelLauncherVisible(workbench, available);
  const panelRef = useRef<HTMLDivElement>(null);
  const position = useFloatingSidePanel({
    workbench,
    panelRef,
    visible,
    resizable: policy.resizable,
    bottom: floatingPanelBottom(bottomOffset),
  });
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const previousFullscreen = useRef(fullscreen);
  useLayoutEffect(() => {
    const previous = previousFullscreen.current;
    previousFullscreen.current = fullscreen;
    if (!previous.active || !fullscreen.active || !previous.sideOpen || fullscreen.sideOpen) return;
    const frame = requestAnimationFrame(() => {
      if (bubbleRef.current) bubbleRef.current.focus({ preventScroll: true });
      else workbench.focus.setActiveRegion("main");
    });
    return () => cancelAnimationFrame(frame);
  }, [fullscreen, workbench]);

  return (
    <>
      {launcherVisible || visible ? (
        <SidePanelBubble
          workbench={workbench}
          buttonRef={bubbleRef}
          isOpen={visible}
          bottom={launcherBottom(bottomOffset)}
          icon={bubbleIcon}
          onOpen={onOpen}
        />
      ) : null}
      <SidePanelDropTargets
        source={panelRef}
        alignment={position.dropAlignment}
        bottom={floatingPanelBottom(bottomOffset)}
      />
      {/* Both presentation slots stay connected so hiding cannot release a live iframe. */}
      <BubblePanel
        ref={panelRef}
        isOpen={visible}
        aria-label={translate("sidePanel")}
        testId="workbench-side-panel-floating"
        closeLabel={translate("closeSidePanel")}
        containerProps={{
          bottom: floatingPanelBottom(bottomOffset),
          ...position.frameProps,
          "data-workbench-panel": "side",
          bg: workbenchBackgrounds.main,
        }}
        popOutLabel={translate("reattachSidePanel")}
        header={
          visible && policy.showHeader ? (
            <ResourceContextMenu actions={position.actions}>
              <Header
                borderBottomWidth="1px"
                borderColor="border.subtle"
                variant="main"
                gap="sm"
                aria-label={translate("sidePanelHeader")}
                aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"
                data-workbench-panel-header="side"
                tabIndex={0}
                {...position.dragProps}
                onPointerDown={(event) => {
                  const target = event.target as Element;
                  if (
                    !event.currentTarget.contains(target) ||
                    target.closest(
                      'button,a,input,textarea,select,[role="tab"],[role="button"],[role="slider"],[role^="menuitem"],[contenteditable="true"]',
                    )
                  )
                    return;
                  position.dragProps.onPointerDown(event);
                }}
              >
                <WorkbenchSidePanelHeader header={header} />
                {!fullscreen.active ? (
                  <Tooltip content={translate("reattachSidePanel")}>
                    <IconButton
                      size={PANEL_HEADER_CONTROL_SIZE}
                      variant="ghost"
                      aria-label={translate("reattachSidePanel")}
                      onClick={() => workbench.shell.setSidePanelPresentation("attached")}
                    >
                      <SquareArrowOutUpRight size={16} />
                    </IconButton>
                  </Tooltip>
                ) : null}
                {policy.canClose ? (
                  <Tooltip content={translate("closeSidePanel")}>
                    <IconButton
                      size={PANEL_HEADER_CONTROL_SIZE}
                      variant="ghost"
                      aria-label={translate("closeSidePanel")}
                      onClick={() =>
                        fullscreen.active
                          ? workbench.fullscreen.hideSide()
                          : workbench.shell.setRegionOpen("side", false)
                      }
                    >
                      <Minus size={16} />
                    </IconButton>
                  </Tooltip>
                ) : null}
              </Header>
            </ResourceContextMenu>
          ) : null
        }
        onPopOut={() => workbench.sidePanel.setMode("attached")}
        menu={visible ? <WorkbenchSidePanelHeader header={header} /> : undefined}
        overlay={
          <>
            <WorkbenchTabDropTarget region="side" visible={visible} />
            {visible && policy.resizable && !position.dropAlignment ? (
              <FloatingSidePanelResizeHandle alignment={position.resizeAlignment} resizeProps={position.resizeProps} />
            ) : null}
          </>
        }
      >
        <WorkbenchFocusRegion workbench={workbench} region="side" display="flex" flex="1" minH="0">
          <Flex ref={contentSlotRef} flex="1" minH={0} direction="column" />
        </WorkbenchFocusRegion>
      </BubblePanel>
    </>
  );
};
