import { Box, Flex, IconButton, Text } from "@chakra-ui/react";
import { Header, ScopedPopover as Popover, Portal, ResizableSplitLayout, Tooltip } from "@pstdio/ui";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchPanelRenderInput, type WorkbenchRendererRegistration } from "../model";
import { ControlSlot } from "../shell/header/control-slot";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchTranslation } from "../use-workbench-translation";
import { FileTreeSwitch } from "./panel-switches";
import { DismissResourceMenu } from "./resource-list/dismiss-resource-menu";
import { SharedPanel } from "./shared-panel";
import { useViewPanelStorage, type ViewPanelChild, viewPanelSize } from "./use-view-panels";

const bodyMinPx = 240;
const separatorPx = 1;

export interface ResolvedViewPanel {
  child: ViewPanelChild;
  binding: WorkbenchRendererRegistration;
  label: string;
  icon?: string;
}

interface ViewPanelsProps {
  input: WorkbenchPanelRenderInput;
  viewId: string;
  panels: ResolvedViewPanel[];
  fileTree?: ResolvedViewPanel;
  open: ViewPanelChild[];
  narrow: boolean;
  /** The panels do not fit beside the body, so they open over it. */
  overlaid: boolean;
  nested: boolean;
  onClose: (panel: ViewPanelChild) => void;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
  children: ReactNode;
}

/** Names an open panel whose button floats over the body. That button is hidden meanwhile, so this row closes it. */
const PanelTitle = ({ label, onClose }: { label: string; onClose: () => void }) => {
  const { t: translate } = useWorkbenchTranslation();
  const close = translate("closeNamed", { name: label });
  return (
    <Header flexShrink="0" justifyContent="space-between" ps="sm">
      <Text textStyle="label/S/medium" truncate>
        {label}
      </Text>
      <Tooltip content={close}>
        <IconButton size="xs" variant="ghost" aria-label={close} onClick={onClose}>
          <WorkbenchIcon name="X" />
        </IconButton>
      </Tooltip>
    </Header>
  );
};

const ViewPanel = (
  props: Pick<ViewPanelsProps, "input" | "nested" | "overlaid" | "onClose" | "renderChild"> & {
    panel: ResolvedViewPanel;
  },
) => {
  const { input, nested, overlaid, onClose, renderChild } = props;
  const { child, binding, label } = props.panel;
  const { instance } = input;
  const viewId = binding.id;
  const { resource } = instance;
  // Documents of one resource open as separate views around the same panel.
  const documents = Boolean(instance.viewId && getWorkbenchRenderers(input.workbench).getFileRenderer(instance.viewId));
  const shareKey =
    documents && resource && !nested && !overlaid
      ? JSON.stringify([input.panel.region, instance.viewId, child.id, resource.type, resource.id])
      : undefined;
  return (
    <Box
      data-view-panel={child.id}
      // The view inside can be a region with the same name.
      role="group"
      aria-label={label}
      display="flex"
      flexDirection="column"
      flex={overlaid ? "0 1 auto" : "1"}
      minH="0"
      minW="0"
      overflow="hidden"
    >
      {child.toggle === "floating" && <PanelTitle label={label} onClose={() => onClose(child)} />}
      <Box flex={overlaid ? "0 1 auto" : "1"} minH="0" {...(overlaid && { display: "flex", flexDirection: "column" })}>
        <SharedPanel shareKey={shareKey} input={input}>
          {renderChild(binding, {
            ...input,
            sizing: overlaid ? "bounded-height" : input.sizing,
            viewId,
            statusBar: false,
            instance: {
              ...instance,
              instanceId: `${instance.instanceId}:${child.id}`,
              panelId: viewId,
              viewId,
              viewPanelPath: [...(instance.viewPanelPath ?? []), child.id],
              // Navigation, open state, and terminal lifetime follow the layout widget at any depth.
              menuOwnerWidgetId: nested ? instance.menuOwnerWidgetId : instance.instanceId,
              tab: undefined,
            },
            panel: { ...input.panel, id: viewId, rendererId: viewId },
          })}
        </SharedPanel>
      </Box>
    </Box>
  );
};

/** A transient panel belongs to its trigger, never to the saved split layout. */
export const PanelPopover = (
  props: Pick<ViewPanelsProps, "input" | "nested" | "renderChild"> & {
    panel: ResolvedViewPanel;
  },
) => {
  const { panel } = props;
  const { child, label, icon } = panel;
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const right = child.side === "right";
  return (
    <Popover.Root
      lazyMount
      unmountOnExit
      open={open}
      // Restoring the workspace session can focus its composer while the menu opens.
      onFocusOutside={(event) => {
        const target = event.detail.originalEvent.target;
        if (target instanceof Element && target.closest('[data-workbench-panel="side"]')) event.preventDefault();
      }}
      onOpenChange={({ open }) => setOpen(open)}
      positioning={{ placement: right ? "bottom-end" : "bottom-start" }}
    >
      <Tooltip content={label}>
        <Popover.Trigger asChild>
          <IconButton size="xs" variant={open ? "subtle" : "ghost"} aria-label={label} ms={right ? "auto" : undefined}>
            <WorkbenchIcon name={icon ?? (right ? "PanelRight" : "PanelLeft")} />
          </IconButton>
        </Popover.Trigger>
      </Tooltip>
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            aria-label={label}
            display="flex"
            flexDirection="column"
            w={`${viewPanelSize(child).defaultPx}px`}
            maxW="var(--available-width)"
            // The virtualized list fills its viewport and has no intrinsic height.
            h="min(14rem, var(--available-height))"
            overflow="hidden"
            p="0"
          >
            <DismissResourceMenu value={close}>
              <ViewPanel {...props} overlaid={false} onClose={close} />
            </DismissResourceMenu>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};

/** Each panel keeps the width the user gave it, wherever its view opens. */
const usePanelWidth = (viewId: string, panel: ViewPanelChild) => {
  const storage = useViewPanelStorage();
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const key = `view-panel-width:${viewId}:${panel.id}`;
  const width = chosen[key] ?? (Number(storage?.getItem(key)) || viewPanelSize(panel).defaultPx);
  const setWidth = (next: number) => {
    setChosen((previous) => ({ ...previous, [key]: next }));
    storage?.setItem(key, String(next));
  };
  return [width, setWidth] as const;
};

// Keep both halves of the file header in the split so the path follows the editor when the tree resizes.
const FilePane = ({ controls, children }: { controls: ReactNode; children: ReactNode }) => (
  <Flex direction="column" flex="1" h="full" minH="0" minW="0">
    <Header variant="narrow" flexShrink={0} gap="2xs" bg="bg" borderBottomWidth="1px" borderColor="border.subtle">
      {controls}
    </Header>
    <Flex flex="1" minH="0" minW="0">
      {children}
    </Flex>
  </Flex>
);

const ViewPanelSplit = (props: ViewPanelsProps & { side: "left" | "right"; reservedPx: number }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { side, reservedPx, viewId, open, narrow, onClose, children, input, nested, renderChild } = props;
  const panels = props.panels.filter(({ child }) => child.side === side);
  const active = panels.find(({ child }) => open.includes(child));
  const panel = active ?? panels[0]!;
  const [width, setWidth] = usePanelWidth(viewId, panel.child);
  const { minPx, maxPx } = viewPanelSize(panel.child);
  const singlePane = active ? "panel" : "content";
  const fileTree = side === "left" ? props.fileTree : undefined;
  const toggle = fileTree && <FileTreeSwitch panel={fileTree} open={active === fileTree} onToggle={onClose} />;
  const instanceId = input.instance.instanceId;
  const panelBody = active && (
    <ViewPanel
      key={active.child.id}
      panel={active}
      input={input}
      nested={nested}
      overlaid={false}
      onClose={onClose}
      renderChild={renderChild}
    />
  );
  return (
    <ResizableSplitLayout
      minH="0"
      minW="0"
      layout={narrow ? singlePane : "split"}
      resizable={!narrow}
      resizableSide={side}
      resizablePanel={
        fileTree && active === fileTree ? (
          <FilePane
            controls={
              <>
                {toggle}
                <ControlSlot name={`file-search:${instanceId}:${fileTree.child.id}`} />
              </>
            }
          >
            {panelBody}
          </FilePane>
        ) : (
          panelBody
        )
      }
      contentPanel={
        fileTree ? (
          <FilePane
            controls={
              <>
                {active !== fileTree && toggle}
                <ControlSlot name={`file-path:${instanceId}`} flex="1" overflow="hidden" />
              </>
            }
          >
            {children}
          </FilePane>
        ) : (
          children
        )
      }
      collapsed={!active}
      defaultSizePx={width}
      minSizePx={minPx}
      maxSizePx={maxPx}
      contentMinSizePx={bodyMinPx + reservedPx}
      resizeLabel={translate("resizeNamed", { name: panel.label })}
      separator="line"
      onSizeChange={setWidth}
      onCollapsedChange={() => active && onClose(active.child)}
    />
  );
};

/** A panel over the body, at the edge where it would otherwise stand. */
const OverlaidViewPanel = (
  props: ViewPanelsProps & { panel: ResolvedViewPanel; body: RefObject<HTMLElement | null> },
) => {
  const { panel, body, onClose, input, nested, renderChild } = props;
  const getAnchorRect = () => {
    const rect = body.current?.getBoundingClientRect();
    return rect ? { x: rect.x, y: rect.y, width: rect.width, height: 0 } : null;
  };
  return (
    <Popover.Root
      open
      onOpenChange={(details) => !details.open && onClose(panel.child)}
      // Its switch or its title closes it. A click in the body can be part of using the panel.
      closeOnInteractOutside={false}
      positioning={{
        placement: panel.child.side === "left" ? "bottom-start" : "bottom-end",
        getAnchorRect,
        offset: { mainAxis: 0 },
        flip: false,
        slide: false,
        overflowPadding: 0,
      }}
    >
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            aria-label={panel.label}
            display="flex"
            flexDirection="column"
            w={`${viewPanelSize(panel.child).defaultPx}px`}
            maxW="var(--available-width)"
            // As tall as its content, within the view it lies over.
            maxH="min(40rem, calc(var(--available-height) - {spacing.2xs} * 2))"
            m="2xs"
            p="0"
            overflow="hidden"
          >
            <ViewPanel
              overlaid
              panel={panel}
              input={input}
              nested={nested}
              onClose={onClose}
              renderChild={renderChild}
            />
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};

/** Panels stay beside the body in the same split layout as the workbench's own panels, where they fit. */
export const ViewPanels = (props: ViewPanelsProps) => {
  const { panels, overlaid, children } = props;
  const body = useRef<HTMLDivElement>(null);
  const has = (side: string) => panels.some(({ child }) => child.side === side);
  // The split stays around an overlaid panel, so the body keeps its state when the view gets narrow or wide.
  const open = overlaid ? [] : props.open;
  const rightOpen = open.find(({ side }) => side === "right");
  const right = has("right") ? (
    <ViewPanelSplit {...props} open={open} side="right" reservedPx={0}>
      {children}
    </ViewPanelSplit>
  ) : (
    children
  );
  if (!panels.length) return children;
  const over = overlaid && panels.find(({ child }) => props.open.includes(child));
  return (
    <Box ref={body} display="flex" flex="1" minH="0" minW="0">
      {has("left") ? (
        <ViewPanelSplit
          {...props}
          open={open}
          side="left"
          reservedPx={rightOpen ? viewPanelSize(rightOpen).minPx + separatorPx : 0}
        >
          {right}
        </ViewPanelSplit>
      ) : (
        right
      )}
      {over && <OverlaidViewPanel key={over.child.id} {...props} panel={over} body={body} />}
    </Box>
  );
};
