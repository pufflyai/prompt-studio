import { Box, Center } from "@chakra-ui/react";
import { contributionRefId, resourceKey } from "@pstdio/sdk/extensions";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import type { ReactNode } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type {
  RegisteredPlaceholderContribution,
  RegisteredWidgetContribution,
  RegisteredWorkbenchView,
  WorkbenchCore,
  WorkbenchPanelContribution,
  WorkbenchPanelRenderInput,
  WorkbenchRegion,
  WorkbenchWidgetPlacement,
} from "../../model";
import { getWorkbenchRenderers } from "../../model";
import { toPanelContribution, toPanelInstance } from "../../model/registries/layout/panel-api";
import { placesActivity } from "../../renderers/places-activity";
import { WorkbenchActionErrors } from "../notifications/action-errors";
import { WorkbenchResourceActivity } from "../resource-activity/resource-activity";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { presentsResourceActivity } from "./resource-activity-presentation";
import { WorkbenchWidgetContents } from "./widget-contents";

interface WorkbenchWidgetHostProps {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  /** Render an instance-owned companion view without replacing the owning viewer identity. */
  viewId?: string;
  widget?: RegisteredWidgetContribution | RegisteredPlaceholderContribution;
  region?: WorkbenchRegion;
  sizing?: WorkbenchPanelRenderInput["sizing"];
  statusBar?: boolean;
  visible?: WorkbenchPanelRenderInput["visible"];
  placementOpen?: WorkbenchPanelRenderInput["placementOpen"];
  placementSelected?: WorkbenchPanelRenderInput["placementSelected"];
}

const WorkbenchWidgetFallback = (props: { label: string }) => {
  const { label } = props;

  return (
    <Center h="full" w="full" color="fg.muted" p="md" aria-label={label}>
      <WorkbenchIcon name="circle-alert" size={20} />
    </Center>
  );
};

interface WorkbenchRenderedWidgetFrameProps {
  children: ReactNode;
  centered: boolean;
  contentHeight: boolean;
  boundedTree: boolean;
}

const WorkbenchRenderedWidgetFrame = (props: WorkbenchRenderedWidgetFrameProps) => {
  const { children } = props;

  return (
    <Box
      flex="1"
      minW="0"
      minH="0"
      w="full"
      h={props.contentHeight ? "auto" : "full"}
      overflow="hidden"
      display={props.centered || props.boundedTree ? "flex" : undefined}
      flexDirection={props.boundedTree ? "column" : undefined}
      alignItems={props.centered ? "center" : undefined}
    >
      {children}
    </Box>
  );
};

// A tree owns its scrollbar. Its virtual spacer must not size the region to the full file list
// and turn every row into a visible row. A view with side panels divides the region's height,
// so a long panel scrolls alone and does not push the body and the action strip out of view.
const scrollsItself = (view: RegisteredWorkbenchView | undefined) =>
  view?.body.kind === "tree" ||
  view?.content?.children.some(({ kind }) => ["panel", "activity", "include"].includes(kind));

const noopRefresh = () => undefined;

const toHostedPanel = (input: {
  placement: WorkbenchWidgetPlacement;
  region?: WorkbenchRegion;
  view?: RegisteredWorkbenchView;
  widget?: RegisteredWidgetContribution | RegisteredPlaceholderContribution;
}) => {
  if (input.view) {
    return {
      id: input.placement.contributionId,
      title: input.placement.title ?? input.view.title,
      icon: input.view.icon,
      region: input.region ?? input.widget?.region ?? "main",
      rendererId: input.view.id,
    } satisfies WorkbenchPanelContribution;
  }
  if (input.widget) {
    if ("singleton" in input.widget) return toPanelContribution(input.widget as RegisteredWidgetContribution);
    return input.widget;
  }
  return undefined;
};

const widgetFrameSizing = (props: WorkbenchWidgetHostProps, view?: RegisteredWorkbenchView) => {
  const tree = view?.body.kind === "tree";
  const contentHeight = sizesToContentHeight(props.sizing);
  // A tree owns its scrollbar. In a status popover both frames must shrink below the header,
  // or the virtual spacer makes every row appear visible and triggers the next page.
  const boundedTree = tree && props.sizing === "bounded-height" && Boolean(props.statusBar);
  return {
    contentHeight,
    boundedTree,
    contain: scrollsItself(view) && !contentHeight ? ("size" as const) : undefined,
    // Other widgets can grow past their region and use its ScrollArea.
    flex: boundedTree ? "1 1 auto" : "1 0 auto",
  };
};

export const WorkbenchWidgetHost = (props: WorkbenchWidgetHostProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, placement } = props;
  // A contribution can be replaced without changing its retained placement.
  const widget = useWorkbenchStore(
    workbench.layout.store,
    () => props.widget ?? workbench.layout.getWidget(placement.contributionId),
  );
  const viewId = props.viewId ?? placement.viewId;
  const view = viewId ? workbench.views.getView(viewId) : undefined;
  const rendererId = view?.id ?? widget?.rendererId ?? "";
  const refresh = noopRefresh;
  const rendererFromStore = useWorkbenchStore(
    getWorkbenchRenderers(workbench).store,
    (state) => state.renderers[rendererId],
  );
  const renderer = rendererFromStore ?? getWorkbenchRenderers(workbench).getRenderer(rendererId);
  useWorkbenchStore(getWorkbenchRenderers(workbench).store, (state) => state.refreshKeys[rendererId] ?? 0);

  const instance = toPanelInstance(placement);
  const resource = instance.resource;
  const activity = useWorkbenchStore(workbench.resources.store, () =>
    resource ? workbench.resources.getKind(resource.type, resource.extensionId)?.activity : undefined,
  );
  const showsActivity = useWorkbenchStore(workbench.pages.store, () =>
    presentsResourceActivity(
      resource,
      view?.body.kind,
      workbench.pages.listPages(),
      view?.id,
      (ref) => workbench.views.getView(contributionRefId(ref))?.id,
    ),
  );

  if (!widget && !view) {
    return <WorkbenchWidgetFallback label={translate("widgetMissing")} />;
  }
  const panel = toHostedPanel({ placement, region: props.region, view, widget });
  if (!panel) return <WorkbenchWidgetFallback label={translate("viewMissing")} />;
  const frame = widgetFrameSizing(props, view);

  return (
    <Box
      data-workbench-presentation={placement.widgetId}
      data-workbench-view={view?.id ?? placement.contributionId}
      data-workbench-renderer={renderer ? "mounted" : "missing"}
      display="flex"
      flexDirection="column"
      flex={frame.flex}
      minW="0"
      minH="0"
      w="full"
      position="relative"
      overflow="hidden"
      contain={frame.contain}
    >
      <WorkbenchActionErrors workbench={workbench} target={placement.widgetId} />
      {renderer ? (
        <WorkbenchRenderedWidgetFrame
          centered={props.region === "status" || Boolean(props.viewId)}
          contentHeight={frame.contentHeight}
          boundedTree={frame.boundedTree}
        >
          <WorkbenchWidgetContents
            renderer={renderer}
            webview={view?.body.kind === "webview" || renderer.id === "webview:bridge"}
            input={{
              workbench,
              panel,
              instance,
              viewId: view?.id,
              refresh,
              sizing: props.sizing,
              statusBar: props.statusBar ?? props.region === "status",
              visible: props.visible,
              placementOpen: props.placementOpen,
              placementSelected: props.placementSelected,
            }}
            // Status details are prepared while closed. File views start their async reads immediately.
            defer={!props.statusBar && view?.body.kind !== "file" && ["main", "side", "bottom"].includes(panel.region)}
          />
        </WorkbenchRenderedWidgetFrame>
      ) : (
        <WorkbenchWidgetFallback label={translate("rendererMissing", { name: rendererId })} />
      )}
      {!props.viewId &&
        !placesActivity(view) &&
        !workbench.viewMenus
          .listViewMenus()
          .some((menu) => menu.ownerViewId === view?.id && menu.purpose === "activity") &&
        resource &&
        activity &&
        showsActivity &&
        props.region === "main" && (
          <WorkbenchResourceActivity
            key={resourceKey(resource)}
            workbench={workbench}
            binding={activity}
            resource={resource}
            visible={props.visible ?? true}
          />
        )}
    </Box>
  );
};
