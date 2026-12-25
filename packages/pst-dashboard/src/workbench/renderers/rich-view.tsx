import { Box, Button, Flex } from "@chakra-ui/react";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { Header, PANEL_HEADER_HEIGHT, ViewToolbarHost } from "@pstdio/ui";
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
import { useSingleHeader } from "../shell/header/use-single-header";
import { WorkbenchIcon } from "../shell/shared/icon";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { LegacyViewActions } from "./legacy-view-actions";
import { LiveContent } from "./live-content";
import { useViewActions, useViewResource } from "./use-view-actions";
import { useViewPanels } from "./use-view-panels";
import { type ResolvedViewPanel, ViewPanels } from "./view-panel";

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
    py="2xs"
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

// A Panel opens beside the body, so its toggle sits at that end of the row.
const PanelToggles = (props: {
  panels: ResolvedViewPanel[];
  open: ResolvedViewPanel["child"][];
  onToggle(child: ResolvedViewPanel["child"]): void;
}) =>
  props.panels.map(({ child, label, icon }, index) => (
    <Button
      key={child.id}
      size="xs"
      variant={props.open.includes(child) ? "subtle" : "ghost"}
      aria-expanded={props.open.includes(child)}
      ms={child.side === "right" && index === 0 ? "auto" : undefined}
      onClick={() => props.onToggle(child)}
    >
      <WorkbenchIcon name={icon} />
      {label}
    </Button>
  ));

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

const Companions = ({ input, trailing }: { input: WorkbenchPanelRenderInput; trailing: boolean }) => {
  const panel = workbenchPanelRegions.find((region) => region === input.panel.region);
  if (!panel || input.visible === false) return null;
  return <ControlSlot name={`companions:${panel}`} data-view-companions={panel} ms={trailing ? "auto" : undefined} />;
};

/** The view's own bar, or the row that already names the page. */
const HeaderControls = ({ host, children }: { host: HTMLElement | undefined; children: ReactNode }) =>
  host ? createPortal(children, host) : <ControlBar edge="header">{children}</ControlBar>;

/** Where the page's header controls go when the mode shows them beside the page's location. */
const usePageControlSlots = ({ workbench, panel, visible }: WorkbenchPanelRenderInput, primary: boolean) => {
  const singleHeader = useSingleHeader(workbench);
  const controls = useControlSlot("page-controls");
  const toolbar = useControlSlot("page-toolbar");
  return singleHeader && primary && panel.region === "main" && visible !== false ? { controls, toolbar } : {};
};

export const RichView = (props: Props) => {
  // Renderers and context keys are read from registries that change without a new reference.
  "use no memo";
  const { input, viewId, children, renderChild, parents } = props;
  const { workbench, instance, panel } = input;
  useWorkbenchStore(workbench.views.store, (state) => state.views);
  const content = workbench.views.getView(viewId)?.content;
  const nested = parents.length > 0;
  const primary = !nested && showsResource(input);
  const resource = useViewResource(input);
  const actions = useViewActions(input, viewId, resource, !primary);
  const panels = resolvePanels(workbench, content, parents);
  const { ref, narrow, open, toggle } = useViewPanels(
    input,
    viewId,
    panels.map((entry) => entry.child),
    resource,
  );

  const strips = { header: [] as ReactNode[], footer: [] as ReactNode[] };
  const toggles = { header: [] as ResolvedViewPanel[], footer: [] as ResolvedViewPanel[] };
  let edge: ControlEdge = "header";
  for (const [index, child] of (content?.children ?? []).entries()) {
    const key = `${viewId}:${index}`;
    const panel = panels.find((entry) => entry.child === child);
    if (child.kind === "body") edge = "footer";
    if (child.kind === "live") strips[edge].push(<LiveContent key={key} input={input} viewId={viewId} />);
    if (child.kind === "action") {
      strips[edge].push(actions.get(key));
      actions.delete(key);
    }
    if (panel) toggles[edge].push(panel);
  }
  const panelToggles = (edge: ControlEdge, side: "left" | "right") => (
    <PanelToggles panels={toggles[edge].filter(({ child }) => child.side === side)} open={open} onToggle={toggle} />
  );
  const endsWithToggles = toggles.header.some(({ child }) => child.side === "right");
  const pageSlots = usePageControlSlots(input, primary);
  // Main shows these actions in its page location, which a detached window does not have.
  const legacy = primary && (panel.region !== "main" || workbench.context.snapshot()[workbenchSingleTabContextKey]);
  // The wrappers always render, so a view that gains controls keeps its body. Without controls they take no space.
  const plain = !content && !(primary && (instance.tab || instance.resource));
  const layout = plain ? { display: "contents" } : undefined;
  return (
    <Flex
      ref={ref}
      data-view-content={viewId}
      direction="column"
      h={sizesToContentHeight(input.sizing) ? "auto" : "full"}
      w="full"
      minH="0"
      minW="0"
      {...layout}
    >
      <HeaderControls host={pageSlots.controls}>
        {panelToggles("header", "left")}
        {strips.header}
        {Array.from(actions.values())}
        {legacy && <LegacyViewActions input={input} />}
        {panelToggles("header", "right")}
        {content && primary && <Companions input={input} trailing={!endsWithToggles} />}
      </HeaderControls>
      <Flex flex="1" minH="0" minW="0" overflow="hidden" {...layout}>
        <ViewPanels
          input={input}
          viewId={viewId}
          panels={panels}
          open={open}
          narrow={narrow}
          nested={nested}
          onClose={toggle}
          renderChild={renderChild}
        >
          <Box flex="1" minH="0" minW="0" overflow="hidden" {...layout}>
            <ViewToolbarHost value={pageSlots.toolbar}>{children}</ViewToolbarHost>
          </Box>
        </ViewPanels>
      </Flex>
      <ControlBar edge="footer">
        {panelToggles("footer", "left")}
        {strips.footer}
        {panelToggles("footer", "right")}
      </ControlBar>
    </Flex>
  );
};
