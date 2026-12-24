import { Box, Button, Flex } from "@chakra-ui/react";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { ActionLayout } from "@pstdio/ui";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchPanelRenderInput, type WorkbenchRendererRegistration } from "../model";
import { createMenuItems } from "../shell/menus/command-menu-items";
import { placementRowAction } from "../shell/shared/placement-menu-actions";
import { usePlacementTab } from "../shell/shared/use-placement-tab";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";

import { viewActions } from "./view-actions";

interface Props {
  input: WorkbenchPanelRenderInput;
  parents: readonly string[];
  viewId: string;
  children: ReactNode;
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
}

import { LegacyViewActions } from "./legacy-view-actions";

type Edge = "left" | "right";

const useNarrowContent = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width <= 580));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, narrow };
};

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

const LiveContent = ({ input, viewId }: Pick<Props, "input" | "viewId">) => {
  const { workbench, instance } = input;
  const live = workbench.views.getView(viewId)?.content?.live;
  const placement = useMemo(() => (live ? { ...instance, tab: live } : undefined), [instance, live]);
  const snapshot = usePlacementTab(placement, workbench);
  const context = { placement: instance.placementIdentity, projectId: workbench.pages.store.getState().projectId };
  const invocation = workbench.viewers.captureContext(instance.placementIdentity);
  return snapshot.content?.map((group) =>
    group.rows.map((row) => {
      const item = placementRowAction(workbench, row, instance.resource, context, invocation);
      return (
        <Button
          key={JSON.stringify([group.id, row.id])}
          size="xs"
          variant="ghost"
          aria-label={item.label}
          title={group.label}
          aria-pressed={item.isSelected}
          disabled={item.isDisabled || !row.action}
          onClick={item.onClick}
        >
          <ActionLayout layout={item.actionLayout} icon={item.icon} label={item.label} />
        </Button>
      );
    }),
  );
};

const PanelBody = ({
  input,
  binding,
  side,
  id,
  label,
  renderChild,
  narrow,
}: Pick<Props, "input" | "renderChild"> & {
  binding: WorkbenchRendererRegistration;
  side: Edge;
  id: string;
  label: string;
  narrow: boolean;
}) => {
  const { instance } = input;
  const viewId = binding.id;
  return (
    <Box
      data-view-panel={id}
      role="region"
      aria-label={label}
      order={side === "left" ? -1 : 1}
      w={narrow ? "full" : "320px"}
      maxW={narrow ? "full" : "55%"}
      minW="120px"
      overflow="hidden"
      borderInline="1px solid"
      borderColor="border"
      css={{ resize: narrow ? "none" : "horizontal", direction: side === "right" ? "rtl" : "ltr" }}
    >
      <Box h="full" dir="ltr">
        {renderChild(binding, {
          ...input,
          viewId,
          statusBar: false,
          instance: {
            ...instance,
            instanceId: `${instance.instanceId}:${id}`,
            panelId: viewId,
            viewId,
            menuOwnerWidgetId: instance.instanceId,
            tab: undefined,
          },
          panel: { ...input.panel, id: viewId, rendererId: viewId },
        })}
      </Box>
    </Box>
  );
};

const useFileSelection = (
  workbench: WorkbenchPanelRenderInput["workbench"],
  fileMode: boolean,
  file: unknown,
  resourceId: string | undefined,
  reset: (state: Record<string, never>) => void,
) => {
  useEffect(() => {
    if (!fileMode) return;
    reset({});
    if (!file) return;
    const subscription = workbench.navigation.onDidOpenTarget((target) => {
      if (target.kind !== "viewer" && target.kind !== "page") return;
      if (target.resource?.id === resourceId && target.resource?.metadata?.workspaceFilePath === file) reset({});
    });
    return () => subscription.dispose();
  }, [workbench, fileMode, file, resourceId, reset]);
};

// One child per edge and at most four generations cap a fully expanded tree at 31 bodies.
const maxPanelDepth = 4;
const useControls = (input: WorkbenchPanelRenderInput, viewId: string, narrow: boolean, ownerOnly: boolean) => {
  const { workbench, instance } = input;
  const [chosen, setChosen] = useState<Partial<Record<Edge, string | null>>>({});
  useWorkbenchStore(workbench.commands.store, (s) => s.commands);
  useWorkbenchStore(workbench.context.store, (s) => s.values);
  useWorkbenchStore(workbench.resources.preview.store, (s) => s.changes);
  const subject = instance.resource;
  const kind = subject && workbench.resources.getKind(subject.type, subject.extensionId);
  const current = kind?.resolve && subject ? kind.resolve(subject) : subject;
  const resource = current && workbench.resources.preview.resolve(current);
  const file = resource?.metadata?.workspaceFilePath;
  const fileMode =
    narrow &&
    resource?.type === "workspace" &&
    Boolean(getWorkbenchRenderers(workbench).getFileRenderer(viewId)?.documentKey);
  useFileSelection(workbench, fileMode, file, resource?.id, setChosen);
  const buttons = createMenuItems({
    workbench,
    menuPath: [],
    items: viewActions(workbench, { viewId, resource, ownerOnly }),
    context: { resource, placement: instance.placementIdentity, projectId: workbench.pages.store.getState().projectId },
    onRequestParams: ({ request }) => workbench.commandPalette.requestParams(request),
  });
  const actions = new Map(
    buttons.map((item) => [
      item.id,
      <Button
        key={item.id}
        data-view-action={item.id}
        size="xs"
        variant="ghost"
        aria-label={item.label}
        title={item.description}
        disabled={item.disabled}
        onClick={() => item.onAction?.()}
      >
        <ActionLayout
          layout={item.actionLayout}
          icon={typeof item.icon === "function" ? null : item.icon}
          label={item.label}
        />
      </Button>,
    ]),
  );
  return { chosen, setChosen, resource, fileMode, file, actions };
};
export const RichView = ({ input, viewId, children, renderChild, parents }: Props) => {
  const { workbench, instance } = input;
  useWorkbenchStore(workbench.views.store, (s) => s.views);
  const views = workbench.views.store.getState().views;
  const content = views[viewId]?.content;
  const { ref, narrow } = useNarrowContent();
  const { chosen, setChosen, resource, fileMode, file, actions } = useControls(
    input,
    viewId,
    narrow,
    parents.length > 0,
  );
  const before: ReactNode[] = [];
  const after: ReactNode[] = [];
  const panels: ReactNode[] = [];
  let strip = before;
  const occupied = new Set<Edge>();
  const appendPanel = (
    child: Extract<
      NonNullable<import("@pstdio/sdk/extensions").ViewContribution["content"]>[number],
      { kind: "panel" }
    >,
    key: string,
    extensionId: string,
  ) => {
    const id = contributionRefId(child.view, extensionId);
    const binding = getWorkbenchRenderers(workbench).getRenderer(id);
    if (!binding || parents.includes(id) || parents.length >= maxPanelDepth) return;
    const { side } = child;
    const label = views[id]?.title ?? child.id;
    const selected = chosen[side];
    const visible = selected === undefined ? child.defaultOpen && !(fileMode && file) : selected === child.id;
    const open = visible && !occupied.has(side) && (!narrow || occupied.size === 0);
    if (open) occupied.add(side);
    strip.push(
      <Button
        key={key}
        size="xs"
        variant="subtle"
        aria-expanded={!!open}
        onClick={() =>
          setChosen((prev) => ({ ...(narrow ? { left: null, right: null } : prev), [side]: open ? null : child.id }))
        }
      >
        {label}
      </Button>,
    );
    if (open)
      panels.push(
        <PanelBody
          key={child.id}
          id={child.id}
          label={label}
          input={input}
          binding={binding}
          side={side}
          narrow={narrow}
          renderChild={renderChild}
        />,
      );
  };
  for (const [index, child] of (content?.children ?? []).entries()) {
    if (child.kind === "body") {
      strip = after;
      continue;
    }
    const key = `${viewId}:${index}`;
    if (child.kind === "action") {
      strip.push(actions.get(key));
      actions.delete(key);
    } else if (child.kind === "live") strip.push(<LiveContent key={key} input={input} viewId={viewId} />);
    else if (content) {
      appendPanel(child, key, content.extensionId);
    }
  }
  if (!content && !instance.tab && !resource) return children;
  return (
    <Flex ref={ref} data-view-content={viewId} direction="column" h="full" w="full" minH="0" minW="0">
      <Strip>
        {before}
        {Array.from(actions.values())}
        {!parents.length && input.panel.region !== "main" && <LegacyViewActions input={input} />}
      </Strip>
      <Flex flex="1" minH="0" minW="0" overflow="hidden">
        <Box flex="1" minH="0" minW="0" overflow="hidden" hidden={narrow && panels.length > 0}>
          {children}
        </Box>
        {panels}
      </Flex>
      <Strip>{after}</Strip>
    </Flex>
  );
};
