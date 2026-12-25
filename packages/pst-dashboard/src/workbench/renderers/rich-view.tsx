import { Box, Button, Flex } from "@chakra-ui/react";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import type { ReactNode } from "react";
import {
  getWorkbenchRenderers,
  type RegisteredWorkbenchView,
  type WorkbenchCore,
  type WorkbenchPanelRenderInput,
  type WorkbenchRendererRegistration,
  workbenchPanelRegions,
} from "../model";
import { workbenchSingleTabContextKey } from "../model/workbench-built-ins";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";
import { LegacyViewActions } from "./legacy-view-actions";
import { LiveContent } from "./live-content";
import { useViewActions, useViewResource } from "./use-view-actions";
import { useViewPanels } from "./use-view-panels";
import { ViewPanel } from "./view-panel";

interface Props {
  input: WorkbenchPanelRenderInput;
  parents: readonly string[];
  viewId: string;
  children: ReactNode;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
}

const Strip = ({ children }: { children: ReactNode }) => (
  <Flex
    css={{ "&:empty": { display: "none" } }}
    gap="1"
    px="2"
    py="1"
    shrink="0"
    wrap="wrap"
    maxH="30%"
    overflow="auto"
    align="center"
  >
    {children}
  </Flex>
);

interface ViewBodyProps {
  /** Two open panels can be wider than the view together. They shrink before the body disappears. */
  beside: boolean;
  hidden: boolean;
  layout?: { display: string };
  children: ReactNode;
}

const ViewBody = ({ beside, hidden, layout, children }: ViewBodyProps) => (
  <Box flex="1" minH="0" minW={beside ? "240px" : "0"} overflow="hidden" hidden={hidden} {...layout}>
    {children}
  </Box>
);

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
    return [{ child, binding, label: workbench.views.getView(id)?.title ?? child.id }];
  });

// Companions, popovers and dialogs show only their own controls. The page beside them shows its resource's.
const showsResource = ({ statusBar, panel }: WorkbenchPanelRenderInput) =>
  !statusBar && workbenchPanelRegions.some((region) => region === panel.region);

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

  const before: ReactNode[] = [];
  const after: ReactNode[] = [];
  let strip = before;
  for (const [index, child] of (content?.children ?? []).entries()) {
    const key = `${viewId}:${index}`;
    const panel = panels.find((entry) => entry.child === child);
    if (child.kind === "body") strip = after;
    if (child.kind === "live") strip.push(<LiveContent key={key} input={input} viewId={viewId} />);
    if (child.kind === "action") {
      strip.push(actions.get(key));
      actions.delete(key);
    }
    if (panel)
      strip.push(
        <Button
          key={key}
          size="xs"
          variant="subtle"
          aria-expanded={open.includes(panel.child)}
          onClick={() => toggle(panel.child)}
        >
          {panel.label}
        </Button>,
      );
  }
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
      <Strip>
        {before}
        {Array.from(actions.values())}
        {legacy && <LegacyViewActions input={input} />}
      </Strip>
      <Flex flex="1" minH="0" minW="0" overflow="hidden" {...layout}>
        <ViewBody beside={open.length > 0} hidden={narrow && open.length > 0} layout={layout}>
          {children}
        </ViewBody>
        {panels
          .filter((entry) => open.includes(entry.child))
          .map(({ child, binding, label }) => (
            <ViewPanel
              key={child.id}
              panel={child}
              binding={binding}
              label={label}
              input={input}
              narrow={narrow}
              nested={nested}
              renderChild={renderChild}
            />
          ))}
      </Flex>
      <Strip>{after}</Strip>
    </Flex>
  );
};
