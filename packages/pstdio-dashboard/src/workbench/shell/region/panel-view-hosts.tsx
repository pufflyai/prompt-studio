import { UiScopeActivity } from "@pstdio/ui";
import {
  Activity,
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type {
  WorkbenchCore,
  WorkbenchPanelMenuRegion,
  WorkbenchPanelRegion,
  WorkbenchPanelRenderInput,
  WorkbenchWidgetPlacement,
} from "../../model";
import { getWorkbenchPanelForMenuRegion, workbenchPanelMenuRegions, workbenchPanelRegions } from "../../model";
import {
  isRetiredViewerHost,
  releaseViewerHosts,
  reopenViewerHost,
  viewerHostKey,
} from "../../model/controllers/resource-viewers/viewer-host-continuity";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { resolveResourcePreview } from "../../model/registries/resources/resource-preview";
import { resolvePanelMenuRegionState } from "../panel-menu/panel-menu-placements";
import { useOpenPlacementIds } from "../shared/use-open-placement-ids";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext } from "../shared/view-activity-context";
import { movePanelHost } from "./move-panel-host";
import { RegionScrollArea } from "./region-scroll-area";
import { isPlacementEligibleForRegion } from "./region-tabs-visibility-hooks";
import { useRetainedViewPlacements } from "./use-retained-view-placements";
import { WorkbenchWidgetHost } from "./widget-host";

type ViewRegion = WorkbenchPanelRegion | WorkbenchPanelMenuRegion;
const viewRegions: ViewRegion[] = [
  ...workbenchPanelRegions,
  ...Object.values(workbenchPanelMenuRegions).flatMap((sides) => Object.values(sides)),
];
const isPanel = (region: ViewRegion): region is WorkbenchPanelRegion =>
  workbenchPanelRegions.includes(region as WorkbenchPanelRegion);

type HeaderSurface = "content" | "header" | "page-header";
type ViewSlot = { node: HTMLDivElement; active: boolean; sizing?: WorkbenchPanelRenderInput["sizing"] };
type ViewSlots = Record<HeaderSurface, Partial<Record<ViewRegion, ViewSlot>>>;
interface PanelViewSlots {
  park(node: HTMLElement): void;
  register(
    region: ViewRegion,
    node: HTMLDivElement | null,
    surface: HeaderSurface,
    active: boolean,
    sizing?: WorkbenchPanelRenderInput["sizing"],
  ): void;
}
const PanelViewContext = createContext<PanelViewSlots | null>(null);
export const usePanelViewSlot = (
  region: ViewRegion | undefined,
  surface: HeaderSurface = "content",
  sizing?: WorkbenchPanelRenderInput["sizing"],
) => {
  const registry = useContext(PanelViewContext);
  const active = useContext(ViewActivityContext);
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const current = useRef<HTMLDivElement | null>(null);
  // The registry is fixed by the host; the ref owns this slot's mounted DOM lifetime.
  const [ref] = useState(() => (next: HTMLDivElement | null) => {
    if (!next && current.current) registry?.park(current.current);
    current.current = next;
    setNode(next);
  });
  useLayoutEffect(() => {
    if (!region) return;
    registry?.register(region, node, surface, active, sizing);
    return () => registry?.register(region, null, surface, false);
  }, [registry, region, node, surface, active, sizing]);
  return { enabled: Boolean(registry && region), ref };
};

interface WorkbenchPanelViewSlotProps {
  slotRef: Ref<HTMLDivElement>;
  hidden: boolean;
  placeholder: ReactNode;
}

export const WorkbenchPanelViewSlot = (props: WorkbenchPanelViewSlotProps) => {
  const { slotRef, hidden, placeholder } = props;
  return (
    <>
      {placeholder ? <RegionScrollArea hidden={hidden}>{placeholder}</RegionScrollArea> : null}
      {/* Keep the slot connected when chrome or a placeholder hides retained views. */}
      <div
        ref={slotRef}
        style={{
          display: hidden || placeholder ? "none" : "flex",
          flexDirection: "column",
          flex: "1",
          minHeight: 0,
          width: "100%",
          minWidth: 0,
        }}
      />
    </>
  );
};

const PanelViewPortal = (props: {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  slot?: HTMLElement;
  headerSlot?: HTMLElement;
  headerActive: boolean;
  sizing?: WorkbenchPanelRenderInput["sizing"];
  region?: ViewRegion;
  active: boolean;
  placementOpen: boolean;
  placementSelected: boolean;
}) => {
  const { workbench, placement, slot, headerSlot, headerActive, region, active } = props;
  const view = useWorkbenchStore(workbench.views.store, () =>
    placement.viewId ? workbench.views.getView(placement.viewId) : undefined,
  );
  const headerViewId = view?.header?.viewId;
  const collection =
    view?.body.kind === "dataTable" || view?.body.kind === "kanban" || view?.body.kind === "resourceList";
  // The portal target is stable for the life of a view. Only its DOM parent moves.
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.style.display = "contents";
    node.dataset.workbenchViewHost = "";
    return node;
  });
  const [headerHost] = useState(() => {
    const node = document.createElement("div");
    node.style.display = "contents";
    node.dataset.workbenchViewHost = "";
    return node;
  });
  useLayoutEffect(() => {
    movePanelHost(headerHost, headerSlot);
  }, [headerHost, headerSlot]);
  useEffect(
    () => () => {
      if (!headerHost.hasChildNodes()) headerHost.remove();
    },
    [headerHost],
  );
  useLayoutEffect(() => {
    // Hidden retained views stay connected to keep their iframe browsing context.
    movePanelHost(host, slot);
  }, [host, slot]);
  useEffect(
    () => () => {
      // React removes portal children before passive unmount cleanup. StrictMode
      // replays effects with those children still live, so their host must stay connected.
      if (!host.hasChildNodes()) host.remove();
    },
    [host],
  );
  const activate = () => {
    if (workbench.pages.getContent()?.widgetId === placement.widgetId) {
      workbench.focus.setActiveRegion("main");
      return;
    }
    if (workbench.layout.getLayout().activeWidgetId !== placement.widgetId)
      workbench.layout.activatePanel(placement.widgetId);
  };
  const content = createPortal(
    <div
      data-workbench-instance={placement.widgetId}
      inert={!active}
      onPointerDown={activate}
      onFocusCapture={(event) => {
        if (!event.currentTarget.contains(event.target)) return;
        activate();
        if (region) workbench.focus.setActiveRegion(isPanel(region) ? region : getWorkbenchPanelForMenuRegion(region));
      }}
      style={{
        display: active ? "flex" : "none",
        flex: "1",
        minWidth: 0,
        minHeight: 0,
        width: "100%",
        overflow: "hidden",
      }}
    >
      {/* Each retained view owns its viewport independently of the other tabs. */}
      <UiScopeActivity active={active}>
        <RegionScrollArea>
          {/* Preserve collection state while deferring updates and reads for hidden pages. */}
          <Activity mode={active || !collection ? "visible" : "hidden"}>
            <WorkbenchWidgetHost
              workbench={workbench}
              placement={placement}
              region={region}
              visible={active}
              placementOpen={props.placementOpen}
              placementSelected={props.placementSelected}
              sizing={props.sizing}
            />
          </Activity>
        </RegionScrollArea>
      </UiScopeActivity>
    </div>,
    host,
  );
  return (
    <>
      {content}
      {headerViewId
        ? createPortal(
            <div
              data-workbench-header-for={placement.widgetId}
              inert={!active || !headerActive}
              onPointerDown={activate}
              onFocusCapture={(event) => {
                if (!event.currentTarget.contains(event.target)) return;
                activate();
                if (region)
                  workbench.focus.setActiveRegion(isPanel(region) ? region : getWorkbenchPanelForMenuRegion(region));
              }}
              style={{ display: active && headerActive ? "flex" : "none", flex: "1", minWidth: 0, height: "100%" }}
            >
              <UiScopeActivity active={active && headerActive}>
                <WorkbenchWidgetHost
                  workbench={workbench}
                  placement={placement}
                  viewId={headerViewId}
                  region={region}
                  visible={active && headerActive}
                />
              </UiScopeActivity>
            </div>,
            headerHost,
          )
        : null}
    </>
  );
};

// Retained views belong to the project that opened them. Keying this host by project
// releases them on a switch, while the shell and its view slots stay mounted.
const ProjectViewHosts = (props: { workbench: WorkbenchCore; slots: ViewSlots }) => {
  "use no memo";
  const { workbench, slots } = props;
  const changes = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const layout = useWorkbenchStore(workbench.layout.store, (state) => state.layout);
  const pageState = useWorkbenchStore(workbench.pages.store, (state) => state);
  const content = resolvePageContent(pageState);
  const open = useOpenPlacementIds(workbench);
  useWorkbenchStore(workbench.modes.store, (state) => state.activeModeId);
  const eligibleIn = (region: ViewRegion) => {
    if (!isPanel(region)) return resolvePanelMenuRegionState(workbench, region).widgets;
    return layout.regions[region].widgets.filter(
      (placement) =>
        (!placement.resource || Boolean(resolveResourcePreview(placement.resource, changes))) &&
        isPlacementEligibleForRegion(workbench, region, placement),
    );
  };
  const current = [
    ...(content ? [content] : []),
    ...viewRegions.flatMap((region) => {
      const eligible = eligibleIn(region);
      const selected =
        eligible.find((placement) => placement.widgetId === layout.regions[region].activeWidgetId) ?? eligible[0];
      return eligible.filter(
        (placement) => placement.widgetId === selected?.widgetId || placement.mountStrategy === "keep-mounted",
      );
    }),
  ];
  for (const placement of current) reopenViewerHost(workbench, placement.widgetId);
  const retained = useRetainedViewPlacements(workbench, current, open);
  const hosts = new Map(
    retained
      .filter((placement) => !isRetiredViewerHost(workbench, placement.widgetId))
      .map((placement) => [viewerHostKey(workbench, placement.widgetId), placement]),
  );
  useEffect(
    () => releaseViewerHosts(workbench, new Set(retained.map((placement) => placement.widgetId))),
    [workbench, retained],
  );
  return (
    <>
      {[...hosts].map(([key, placement]) => {
        const region =
          content?.widgetId === placement.widgetId
            ? "main"
            : viewRegions.find((id) => layout.regions[id].widgets.some((p) => p.widgetId === placement.widgetId));
        const peers = region ? eligibleIn(region) : [];
        const selected = region
          ? (peers.find((p) => p.widgetId === layout.regions[region].activeWidgetId) ?? peers[0])
          : undefined;
        const headerSurface = region && slots["page-header"][region]?.active ? "page-header" : "header";
        const placementSelected = content?.widgetId === placement.widgetId || selected?.widgetId === placement.widgetId;
        return (
          <PanelViewPortal
            key={key}
            workbench={workbench}
            placement={placement}
            placementOpen={open.has(placement.widgetId)}
            placementSelected={placementSelected}
            region={region}
            slot={region ? slots.content[region]?.node : undefined}
            sizing={slots.content[region as ViewRegion]?.sizing}
            headerSlot={region && isPanel(region) ? slots[headerSurface][region]?.node : undefined}
            headerActive={Boolean(region && isPanel(region) && slots[headerSurface][region]?.active)}
            active={placementSelected && (!region || slots.content[region]?.active !== false)}
          />
        );
      })}
    </>
  );
};

export const WorkbenchPanelViewHosts = (props: { workbench: WorkbenchCore; children: ReactNode }) => {
  const { workbench, children } = props;
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const parking = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<ViewSlots>({ content: {}, header: {}, "page-header": {} });
  const [registry] = useState<PanelViewSlots>(() => ({
    park: (node) => {
      for (const child of [...node.children]) {
        if (child instanceof HTMLElement && child.hasAttribute("data-workbench-view-host"))
          movePanelHost(child, parking.current);
      }
    },
    register: (region, node, surface, active, sizing) =>
      setSlots((previous) => {
        const current = previous[surface][region];
        if (
          current?.node === (node ?? undefined) &&
          (!node || (current?.active === active && current?.sizing === sizing))
        )
          return previous;
        return {
          ...previous,
          [surface]: { ...previous[surface], [region]: node ? { node, active, sizing } : undefined },
        };
      }),
  }));
  return (
    <PanelViewContext value={registry}>
      <div ref={parking} aria-hidden="true" inert style={{ display: "none" }} />
      {children}
      <ProjectViewHosts key={projectId} workbench={workbench} slots={slots} />
    </PanelViewContext>
  );
};
