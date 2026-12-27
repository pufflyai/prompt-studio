import { Box, IconButton, Text } from "@chakra-ui/react";
import { Header, ScopedPopover as Popover, Portal, ResizableSplitLayout, Tooltip, useHostStorage } from "@pstdio/ui";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchPanelRenderInput, type WorkbenchRendererRegistration } from "../model";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchTranslation } from "../use-workbench-translation";
import { SharedPanel } from "./shared-panel";
import { type ViewPanelChild, viewPanelSize } from "./use-view-panels";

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

/** Each panel keeps the width the user gave it, wherever its view opens. */
const usePanelWidth = (viewId: string, panel: ViewPanelChild) => {
  // Hosts without their own storage keep component state in the browser, as `HostStorageProvider` describes.
  const storage = useHostStorage() ?? globalThis.localStorage;
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const key = `view-panel-width:${viewId}:${panel.id}`;
  const width = chosen[key] ?? (Number(storage?.getItem(key)) || viewPanelSize(panel).defaultPx);
  const setWidth = (next: number) => {
    setChosen((previous) => ({ ...previous, [key]: next }));
    storage?.setItem(key, String(next));
  };
  return [width, setWidth] as const;
};

const ViewPanelSplit = (props: ViewPanelsProps & { side: "left" | "right"; reservedPx: number }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { side, reservedPx, viewId, open, narrow, onClose, children, input, nested, renderChild } = props;
  const panels = props.panels.filter(({ child }) => child.side === side);
  const active = panels.find(({ child }) => open.includes(child));
  const panel = active ?? panels[0]!;
  const [width, setWidth] = usePanelWidth(viewId, panel.child);
  const { minPx, maxPx } = viewPanelSize(panel.child);
  const singlePane = active ? "panel" : "content";
  return (
    <ResizableSplitLayout
      minH="0"
      minW="0"
      layout={narrow ? singlePane : "split"}
      resizable={!narrow}
      resizableSide={side}
      resizablePanel={
        active && (
          <ViewPanel
            key={active.child.id}
            panel={active}
            input={input}
            nested={nested}
            overlaid={false}
            onClose={onClose}
            renderChild={renderChild}
          />
        )
      }
      contentPanel={children}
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
