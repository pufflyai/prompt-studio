import { Box } from "@chakra-ui/react";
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
  captureViewerHost,
  isRetiredViewerHost,
  releaseViewerHosts,
  reopenViewerHost,
  type ViewerHost,
} from "../../model/controllers/resource-viewers/viewer-host-continuity";
import { getActivePlacement } from "../../model/registries/layout/layout-operations";
import { isPlacementEligibleForRegion } from "../../model/registries/layout/panel-widget-eligibility";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { SharedPanelProvider } from "../../renderers/shared-panel";
import { ControlSlotProvider } from "../header/control-slot";
import { resolvePanelMenuRegionState } from "../panel-menu/panel-menu-placements";
import { useOpenPlacementIds } from "../shared/use-open-placement-ids";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";
import { InitialResourcePending } from "../workbench/use-initial-resource";
import { movePanelHost } from "./move-panel-host";
import { RegionScrollArea } from "./region-scroll-area";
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
type ViewSlot = {
  node: HTMLDivElement;
  active: boolean;
  preview: boolean;
  sizing?: WorkbenchPanelRenderInput["sizing"];
};
type ViewSlots = Record<HeaderSurface, Partial<Record<ViewRegion, ViewSlot>>>;
interface PanelViewSlots {
  park(node: HTMLElement): void;
  register(
    region: ViewRegion,
    node: HTMLDivElement | null,
    surface: HeaderSurface,
    active: boolean,
    preview: boolean,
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
  const preview = useContext(ViewPreviewContext);
  const current = useRef<HTMLDivElement | null>(null);
  // The registry is fixed by the host; the ref owns this slot's mounted DOM lifetime.
  const [ref] = useState(() => (next: HTMLDivElement | null) => {
    if (!next && current.current) registry?.park(current.current);
    current.current = next;
  });
  useLayoutEffect(() => {
    if (!region) return;
    return () => registry?.register(region, null, surface, false, false);
  }, [registry, region, surface]);
  useLayoutEffect(() => {
    // Each enabled slot renders its fixed destination even while hidden. React
    // has attached the ref by this point, so publish it in the first commit.
    if (region) registry?.register(region, current.current, surface, active, preview, sizing);
  }, [registry, region, surface, active, preview, sizing]);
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
      <Box
        ref={slotRef}
        display={hidden || placeholder ? "none" : "flex"}
        flexDirection="column"
        flex="1"
        minH="0"
        w="full"
        minW="0"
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
  preview: boolean;
  placementOpen: boolean;
  placementSelected: boolean;
}) => {
  const { workbench, placement, slot, headerSlot, headerActive, region, active, preview } = props;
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
    <Box
      data-workbench-instance={placement.widgetId}
      display={active || preview ? "flex" : "none"}
      inert={!active}
      flex="1"
      minW="0"
      minH="0"
      w="full"
      overflow="hidden"
      onPointerDown={activate}
      onFocusCapture={(event) => {
        if (!event.currentTarget.contains(event.target)) return;
        activate();
        if (region) workbench.focus.setActiveRegion(isPanel(region) ? region : getWorkbenchPanelForMenuRegion(region));
      }}
    >
      {/* The workbench suspends Main on a project switch. Only leaving its page should dismiss overlays. */}
      <UiScopeActivity active={region === "main" ? props.placementSelected : active}>
        <RegionScrollArea>
          {/* Preserve collection state while deferring updates and reads for hidden pages. */}
          <Activity mode={active || preview || !collection ? "visible" : "hidden"}>
            <ViewPreviewContext value={preview && !active}>
              <WorkbenchWidgetHost
                workbench={workbench}
                placement={placement}
                region={region}
                visible={active}
                placementOpen={props.placementOpen}
                placementSelected={props.placementSelected}
                sizing={props.sizing}
              />
            </ViewPreviewContext>
          </Activity>
        </RegionScrollArea>
      </UiScopeActivity>
    </Box>,
    host,
  );
  return (
    <>
      {content}
      {headerViewId
        ? createPortal(
            <Box
              data-workbench-header-for={placement.widgetId}
              display={active && headerActive ? "flex" : "none"}
              inert={!active || !headerActive}
              flex="1"
              minW="0"
              h="full"
              onPointerDown={activate}
              onFocusCapture={(event) => {
                if (!event.currentTarget.contains(event.target)) return;
                activate();
                if (region)
                  workbench.focus.setActiveRegion(isPanel(region) ? region : getWorkbenchPanelForMenuRegion(region));
              }}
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
            </Box>,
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
  const pending = useContext(InitialResourcePending);
  useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const layout = useWorkbenchStore(workbench.layout.store, (state) => state.layout);
  const pageState = useWorkbenchStore(workbench.pages.store, (state) => state);
  const content = resolvePageContent(pageState);
  const open = useOpenPlacementIds(workbench);
  useWorkbenchStore(workbench.modes.store, (state) => state.activeModeId);
  const eligibleIn = (region: ViewRegion) => {
    if (!isPanel(region)) return resolvePanelMenuRegionState(workbench, region).widgets;
    return layout.regions[region].widgets.filter((placement) =>
      isPlacementEligibleForRegion(workbench, region, placement),
    );
  };
  // A transfer changes the widget ID but keeps the same live host. Its destination
  // menu may not have a slot until the user opens it for the first time.
  const mountedMenus = useRef<ViewerHost[]>([]);
  const keepMounted = (placement: WorkbenchWidgetPlacement) =>
    placement.mountStrategy === "keep-mounted" ||
    (placement.role === "panel-menu" && mountedMenus.current.some((host) => host.widgetId === placement.widgetId));
  const current = [
    ...(content ? [content] : []),
    ...viewRegions.flatMap((region) => {
      if (pending && (isPanel(region) ? region : getWorkbenchPanelForMenuRegion(region)) !== "main") return [];
      // An unopened menu has no content slot. Honor explicit eager mounts,
      // but wait for an actual destination before selecting other menu views.
      if (!isPanel(region) && !slots.content[region]) {
        return layout.regions[region].widgets.some(keepMounted) ? eligibleIn(region).filter(keepMounted) : [];
      }
      const eligible = eligibleIn(region);
      const selected = getActivePlacement({ ...layout.regions[region], widgets: eligible });
      return eligible.filter((placement) => placement.widgetId === selected?.widgetId || keepMounted(placement));
    }),
  ];
  for (const placement of current) reopenViewerHost(workbench, placement.widgetId);
  const retained = useRetainedViewPlacements(workbench, current, open);
  const hosts = new Map(
    retained
      .filter((placement) => !isRetiredViewerHost(workbench, placement.widgetId))
      .map((placement) => [captureViewerHost(workbench, placement.widgetId), placement]),
  );
  useLayoutEffect(() => {
    mountedMenus.current = [...hosts].flatMap(([host, placement]) => (placement.role === "panel-menu" ? [host] : []));
  });
  useEffect(
    () => releaseViewerHosts(workbench, new Set(retained.map((placement) => placement.widgetId))),
    [workbench, retained],
  );
  return (
    <>
      {[...hosts].map(([{ key }, placement]) => {
        const region =
          content?.widgetId === placement.widgetId
            ? "main"
            : viewRegions.find((id) => layout.regions[id].widgets.some((p) => p.widgetId === placement.widgetId));
        const slot = region ? slots.content[region] : undefined;
        const active = region && !isPanel(region) ? Boolean(slot?.active) : slot?.active !== false;
        const peers = region ? eligibleIn(region) : [];
        const selected = region && getActivePlacement({ ...layout.regions[region], widgets: peers });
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
            slot={slot?.node}
            sizing={slot?.sizing}
            headerSlot={region && isPanel(region) ? slots[headerSurface][region]?.node : undefined}
            headerActive={Boolean(region && isPanel(region) && slots[headerSurface][region]?.active)}
            active={placementSelected && active}
            preview={placementSelected && Boolean(slot?.preview)}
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
    register: (region, node, surface, active, preview, sizing) =>
      setSlots((previous) => {
        const current = previous[surface][region];
        if (
          current?.node === (node ?? undefined) &&
          (!node || (current?.active === active && current?.preview === preview && current?.sizing === sizing))
        )
          return previous;
        return {
          ...previous,
          [surface]: { ...previous[surface], [region]: node ? { node, active, preview, sizing } : undefined },
        };
      }),
  }));
  return (
    <PanelViewContext value={registry}>
      <Box ref={parking} display="none" aria-hidden="true" inert />
      <ControlSlotProvider>
        <SharedPanelProvider projectId={projectId}>
          {children}
          <ProjectViewHosts key={projectId} workbench={workbench} slots={slots} />
        </SharedPanelProvider>
      </ControlSlotProvider>
    </PanelViewContext>
  );
};
