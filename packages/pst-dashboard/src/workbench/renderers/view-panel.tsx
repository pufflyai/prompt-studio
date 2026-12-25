import { Box } from "@chakra-ui/react";
import { ResizableSplitLayout, useHostStorage } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../model";
import { useWorkbenchTranslation } from "../use-workbench-translation";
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
  nested: boolean;
  onClose: (panel: ViewPanelChild) => void;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
  children: ReactNode;
}

const ViewPanel = (props: Pick<ViewPanelsProps, "input" | "nested" | "renderChild"> & { panel: ResolvedViewPanel }) => {
  const { input, nested, renderChild } = props;
  const { child, binding, label } = props.panel;
  const { instance } = input;
  const viewId = binding.id;
  return (
    <Box data-view-panel={child.id} role="region" aria-label={label} flex="1" minH="0" minW="0" overflow="hidden">
      {renderChild(binding, {
        ...input,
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
          <ViewPanel key={active.child.id} panel={active} input={input} nested={nested} renderChild={renderChild} />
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

/** Panels stay beside the body in the same split layout as the workbench's own panels. */
export const ViewPanels = (props: ViewPanelsProps) => {
  const { panels, open, children } = props;
  const has = (side: string) => panels.some(({ child }) => child.side === side);
  const rightOpen = open.find(({ side }) => side === "right");
  const right = has("right") ? (
    <ViewPanelSplit {...props} side="right" reservedPx={0}>
      {children}
    </ViewPanelSplit>
  ) : (
    children
  );
  if (!has("left")) return right;
  return (
    <ViewPanelSplit {...props} side="left" reservedPx={rightOpen ? viewPanelSize(rightOpen).minPx + separatorPx : 0}>
      {right}
    </ViewPanelSplit>
  );
};
