import { Box, Flex } from "@chakra-ui/react";
import { contributionRefId, workspacePages } from "@pstdio/sdk/extensions";
import { CollectionBarSlotsContext, Header, PANEL_HEADER_HEIGHT } from "@pstdio/ui";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  getWorkbenchRenderers,
  type RegisteredWorkbenchView,
  type WorkbenchCore,
  type WorkbenchPanelRenderInput,
  type WorkbenchRendererRegistration,
  workbenchPanelRegions,
} from "../model";
import { workbenchSingleTabContextKey } from "../model/workbench-built-ins";
import { ControlSlot, useControlSlot } from "../shell/header/control-slot";
import { useShowsPageLocation } from "../shell/header/use-page-location";
import { useSingleHeader } from "../shell/header/use-single-header";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { placesCollectionBar, sharedCollectionRow, useCollectionBarParts } from "./collection-bar-parts";
import { FloatingControls } from "./floating-controls";
import { LegacyViewActions } from "./legacy-view-actions";
import { LiveContent } from "./live-content";
import { PanelSwitches, type PanelSwitchesProps } from "./panel-switches";
import { useFilledPanels } from "./use-filled-panels";
import { useViewActions, useViewResource } from "./use-view-actions";
import { useViewPanels } from "./use-view-panels";
import { ViewFlow } from "./view-flow";
import { PanelPopover, type ResolvedViewPanel, ViewPanels } from "./view-panel";

interface Props {
  input: WorkbenchPanelRenderInput;
  parents: readonly string[];
  viewId: string;
  children: ReactNode;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
}

// A bar without controls, or with nothing but an empty companion slot.
const emptyBar = "&:empty, &:has(> [data-control-slot]:empty:only-child)";

/** A bar of controls above or below the view. It grows when its controls wrap, and disappears without any. */
type ControlEdge = "header" | "footer";

const ControlBar = ({ edge, children }: { edge: ControlEdge; children: ReactNode }) => (
  <Header
    as={edge}
    css={{ [emptyBar]: { display: "none" } }}
    h="auto"
    minH={PANEL_HEADER_HEIGHT}
    maxH="30%"
    py="0"
    gap="2xs"
    flexShrink={0}
    flexWrap="wrap"
    overflow="auto"
    bg="bg"
    borderColor="border.subtle"
    {...(edge === "header" ? { borderBottomWidth: "1px" } : { borderTopWidth: "1px" })}
  >
    {children}
  </Header>
);

/** Controls between the switches of the panels on either side. */
const SidedSwitches = ({ children, ...switches }: PanelSwitchesProps & { children: ReactNode }) => {
  const side = (name: "left" | "right") => switches.panels.filter(({ child }) => child.side === name);
  return (
    <>
      <PanelSwitches {...switches} panels={side("left")} />
      {children}
      <PanelSwitches {...switches} panels={side("right")} />
    </>
  );
};

// One child per edge and at most four generations cap a fully expanded tree at 31 bodies.
const maxPanelDepth = 4;

const resolvePanels = (
  workbench: WorkbenchCore,
  content: RegisteredWorkbenchView["content"],
  parents: readonly string[],
) =>
  (content?.children ?? []).flatMap((child) => {
    if (!content || child.kind !== "panel") return [];
    const id = contributionRefId(child.view, content.extensionId);
    const binding = getWorkbenchRenderers(workbench).getRenderer(id);
    if (!binding || parents.includes(id) || parents.length >= maxPanelDepth) return [];
    const view = workbench.views.getView(id);
    return [{ child, binding, label: view?.title ?? child.id, icon: view?.icon }];
  });

// Companions, popovers and dialogs show only their own controls. The page beside them shows its resource's.
const showsResource = ({ statusBar, panel }: WorkbenchPanelRenderInput) =>
  !statusBar && workbenchPanelRegions.some((region) => region === panel.region);

/** Main lists a resource's actions in its page location, and other panels in their tabs' menus. A detached window and a
 * panel without its header have neither. */
const needsOwnMenu = ({ workbench, panel }: WorkbenchPanelRenderInput) =>
  Boolean(workbench.context.snapshot()[workbenchSingleTabContextKey]) ||
  (panel.region !== "main" && !workbench.shell.getPanelPolicy(panel.region).showHeader);

const Companions = ({ input, trailing }: { input: WorkbenchPanelRenderInput; trailing: boolean }) => {
  const panel = workbenchPanelRegions.find((region) => region === input.panel.region);
  if (!panel || input.visible === false) return null;
  return <ControlSlot name={`companions:${panel}`} data-view-companions={panel} ms={trailing ? "auto" : undefined} />;
};

/** The view's own bar. A row that already names the page or its sections takes the actions and the switches. */
const ViewHeader = (
  props: PanelSwitchesProps & {
    pageHeader: HTMLElement | undefined;
    actions: ReactNode;
    companions: ReactNode;
    children: ReactNode;
  },
) => {
  const { pageHeader, actions, companions, children, ...switches } = props;
  if (pageHeader)
    return (
      <>
        <ControlBar edge="header">{children}</ControlBar>
        {createPortal(
          <>
            {actions}
            <PanelSwitches {...switches} />
            {companions}
          </>,
          pageHeader,
        )}
      </>
    );
  return (
    <ControlBar edge="header">
      <SidedSwitches {...switches}>
        {children}
        {actions}
      </SidedSwitches>
      {companions}
    </ControlBar>
  );
};

/** The row that takes a view's actions and panel switches: the tabs in or around it, or the page's header. */
const usePageHeader = ({ workbench, instance, panel, visible }: WorkbenchPanelRenderInput, primary: boolean) => {
  const singleHeader = useSingleHeader(workbench);
  const besideTabs = useControlSlot(`view-actions:${instance.instanceId}`);
  const controls = useControlSlot("page-controls");
  const inPageHeader = singleHeader && primary && panel.region === "main" && visible !== false;
  return { besideTabs, pageHeader: besideTabs ?? (inPageHeader ? controls : undefined) };
};

type ViewChild = NonNullable<RegisteredWorkbenchView["content"]>["children"][number];

interface ControlSources {
  live(key: string): ReactNode;
  hasPageHeader: boolean;
  /** Live buttons above the view stay with its actions, so they never open a row of their own. */
  liveRows: { header: "header" | "actions"; footer: "footer" };
  /** The page's header takes the actions, so the view's own rows leave them out. */
  actionsInHeader: boolean;
  /** Each authored action is taken out, so the caller can place the ones that remain. */
  actions: ReturnType<typeof useViewActions>;
  panels: ResolvedViewPanel[];
  renderBarPart: ReturnType<typeof useCollectionBarParts>["render"];
}

const isFloating = (child: ViewChild) =>
  (child.kind === "action" && child.placement === "floating") ||
  (child.kind === "panel" && child.toggle === "floating");

/** Sort a view's controls into the rows above and below its body, in the order the view declares them. */
const arrangeControls = (content: RegisteredWorkbenchView["content"], viewId: string, sources: ControlSources) => {
  const { live, hasPageHeader, liveRows, actionsInHeader, actions, panels, renderBarPart } = sources;
  const strips = { header: [] as ReactNode[], footer: [] as ReactNode[], actions: [] as ReactNode[] };
  const toggles = { header: [] as ResolvedViewPanel[], footer: [] as ResolvedViewPanel[] };
  const floating = {
    header: { actions: [] as ReactNode[], panels: [] as ResolvedViewPanel[] },
    footer: { actions: [] as ReactNode[], panels: [] as ResolvedViewPanel[] },
  };
  let edge: ControlEdge = "header";
  for (const [index, child] of (content?.children ?? []).entries()) {
    const key = `${viewId}:${index}`;
    const panel = panels.find((entry) => entry.child === child);
    if (child.kind === "body") edge = "footer";
    if (child.kind === "live") strips[liveRows[edge]].push(live(key));
    const target = isFloating(child) ? floating[edge] : { actions: strips[edge], panels: toggles[edge] };
    if (panel) target.panels.push(panel);
    const inHeader = actionsInHeader || (hasPageHeader && child.kind === "action" && child.placement === "page");
    if (actions.has(key) && !(inHeader && target.actions === strips[edge])) {
      target.actions.push(actions.get(key));
      actions.delete(key);
    }
    const part = renderBarPart(child.kind, key);
    if (part) strips[edge].push(part);
  }
  return { strips, toggles, floating };
};

// A workspace's linked resource list is a transient menu. It must not enter the
// split's width calculation or restore the old docked state from storage.
const arrangePanels = (panels: ResolvedViewPanel[], extensionId?: string) => {
  const popovers =
    extensionId === workspacePages.workspace.extensionId
      ? panels.filter(
          ({ binding, child }) =>
            binding.component === "resourceList" && child.side === "right" && !child.defaultOpen && !child.toggle,
        )
      : [];
  return { popovers, declared: panels.filter((panel) => !popovers.includes(panel)) };
};

const fileTreePanel = (panels: ResolvedViewPanel[], workspaceFiles: boolean) =>
  workspaceFiles
    ? panels.find(({ binding, child }) => binding.component === "tree" && child.side === "left")
    : undefined;

export const RichView = (props: Props) => {
  // Renderers and context keys are read from registries that change without a new reference.
  "use no memo";
  const { input, viewId, children, renderChild, parents } = props;
  const { workbench, instance } = input;
  useWorkbenchStore(workbench.views.store, (state) => state.views);
  const view = workbench.views.getView(viewId);
  const content = view?.content;
  const nested = parents.length > 0;
  const primary = !nested && showsResource(input);
  const resource = useViewResource(input);
  const { besideTabs, pageHeader } = usePageHeader(input, primary);
  const popoverControls = useControlSlot("popover-controls");
  const popoverHeader = input.statusBar && !nested && !placesCollectionBar(content) ? popoverControls : undefined;
  const ownMenu = primary && needsOwnMenu(input);
  const showsPageLocation = useShowsPageLocation(workbench);
  const actions = useViewActions(input, viewId, resource, {
    ownerOnly: !primary,
    hasMenu: primary && !ownMenu && (input.panel.region !== "main" || showsPageLocation),
  });
  const row = sharedCollectionRow(view, {
    besideTabs: Boolean(besideTabs),
    inPageHeader: Boolean(pageHeader),
    inPopover: Boolean(input.statusBar),
  });
  const bar = useCollectionBarParts(content, row);
  const { declared, popovers } = arrangePanels(resolvePanels(workbench, content, parents), content?.extensionId);
  const { panels, probes } = useFilledPanels(input, declared);
  const { ref, narrow, overlaid, open, toggle, workspaceFiles } = useViewPanels(
    input,
    viewId,
    panels.map((entry) => entry.child),
    resource,
  );

  // A view that arranges its own row keeps its actions there, except the ones it declares for the page.
  const actionsInHeader = Boolean(pageHeader) && !placesCollectionBar(content);
  const actionsRow = actionsInHeader ? "actions" : "header";
  const { strips, toggles, floating } = arrangeControls(content, viewId, {
    live: (key) => <LiveContent key={key} input={input} viewId={viewId} />,
    hasPageHeader: Boolean(pageHeader),
    actionsInHeader,
    liveRows: { header: actionsRow, footer: "footer" },
    actions,
    panels,
    renderBarPart: bar.render,
  });
  strips[actionsRow].unshift(...bar.shared);
  const fileTree = fileTreePanel(toggles.header, workspaceFiles);
  const endsWithToggles = toggles.header.some(({ child }) => child.side === "right");
  const companions = content && primary && <Companions input={input} trailing={!endsWithToggles} />;
  // The wrappers always render, so a view that gains controls keeps its body. Without controls they take no space.
  const plain = !content && !(primary && (instance.tab || instance.resource));
  const contentSized = sizesToContentHeight(input.sizing);
  const layout = plain ? { display: "contents" } : undefined;
  return (
    <Flex
      ref={ref}
      data-view-content={viewId}
      direction="column"
      h={contentSized ? "auto" : "full"}
      w="full"
      minH="0"
      minW="0"
      {...layout}
    >
      {probes}
      <ViewHeader
        pageHeader={pageHeader}
        actions={[
          ...strips.actions,
          ...actions.values(),
          ...popovers.map((panel) => (
            <PanelPopover key={panel.child.id} panel={panel} input={input} nested={nested} renderChild={renderChild} />
          )),
        ]}
        panels={toggles.header.filter((panel) => panel !== fileTree)}
        open={open}
        onToggle={toggle}
        companions={companions}
      >
        {popoverHeader ? createPortal(strips.header, popoverHeader) : strips.header}
        {ownMenu && <LegacyViewActions input={input} />}
      </ViewHeader>
      <Flex flex="1" minH="0" minW="0" overflow="hidden" {...layout}>
        <ViewPanels
          input={input}
          viewId={viewId}
          // An empty panel keeps its place, so the body stays mounted when the panel gets content.
          panels={declared}
          fileTree={fileTree}
          open={open}
          narrow={narrow}
          overlaid={overlaid}
          nested={nested}
          onClose={toggle}
          renderChild={renderChild}
        >
          <Box
            position="relative"
            flex="1"
            minH="0"
            minW="0"
            overflow="hidden"
            // A body as tall as its content shrinks and scrolls where less room is left.
            {...(contentSized ? { display: "flex", flexDirection: "column" } : undefined)}
            {...layout}
          >
            <CollectionBarSlotsContext value={bar.slots}>
              <ViewFlow input={input} view={view} resource={resource} parents={parents} renderChild={renderChild}>
                {children}
              </ViewFlow>
            </CollectionBarSlotsContext>
            <FloatingControls edge="top" {...floating.header} open={open} onToggle={toggle} />
            <FloatingControls edge="bottom" {...floating.footer} open={open} onToggle={toggle} />
          </Box>
        </ViewPanels>
      </Flex>
      {strips.footer.length || toggles.footer.length ? (
        <ControlBar edge="footer">
          <SidedSwitches panels={toggles.footer} open={open} onToggle={toggle}>
            {strips.footer}
          </SidedSwitches>
        </ControlBar>
      ) : null}
    </Flex>
  );
};
