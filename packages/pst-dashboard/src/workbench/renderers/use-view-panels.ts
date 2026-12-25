import { resourceKey, type ViewContribution } from "@pstdio/sdk/extensions";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getWorkbenchRenderers, type ResourceRef, type WorkbenchPanelRenderInput } from "../model";
import { viewPanelStatePrefix } from "../model/controllers/panel-menus/panel-menu-state-controller";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";

export type ViewPanelChild = Extract<NonNullable<ViewContribution["content"]>[number], { kind: "panel" }>;

const narrowWidthPx = 580;

/** A narrow view shows its body or one panel. That choice ends when the view widens. */
const useNarrowChoice = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [choice, setChoice] = useState<string | null>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      // A hidden tab reports no width. It keeps the panels it had.
      if (width === 0) return;
      setNarrow(width <= narrowWidthPx);
      if (width > narrowWidthPx) setChoice(undefined);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, narrow, choice, setChoice };
};

const useFileSelection = (
  workbench: WorkbenchPanelRenderInput["workbench"],
  fileMode: boolean,
  file: unknown,
  resourceId: string | undefined,
  reset: (choice: undefined) => void,
) => {
  useEffect(() => {
    if (!fileMode) return;
    reset(undefined);
    if (!file) return;
    const subscription = workbench.navigation.onDidOpenTarget((target) => {
      if (target.kind !== "viewer" && target.kind !== "page") return;
      if (target.resource?.id === resourceId && target.resource?.metadata?.workspaceFilePath === file) reset(undefined);
    });
    return () => subscription.dispose();
  }, [workbench, fileMode, file, resourceId, reset]);
};

/** Which of a view's panels are open: one per edge, or one in total while the view is narrow. */
export const useViewPanels = (
  input: WorkbenchPanelRenderInput,
  viewId: string,
  panels: ViewPanelChild[],
  resource: ResourceRef | undefined,
) => {
  const { workbench, instance } = input;
  const { ref, narrow, choice, setChoice } = useNarrowChoice();
  const saved = useWorkbenchStore(workbench.panelMenuState.store, (state) => state.openByMenuId);
  // Saved choices follow the page scope of Main. A view that stays open beside it keeps its own.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const file = resource?.metadata?.workspaceFilePath;
  const fileMode =
    narrow &&
    resource?.type === "workspace" &&
    Boolean(getWorkbenchRenderers(workbench).getFileRenderer(viewId)?.documentKey);
  useFileSelection(workbench, fileMode, file, resource?.id, setChoice);

  const savedId = (panel: ViewPanelChild) => `${viewPanelStatePrefix(instance.instanceId)}${viewId}:${panel.id}`;
  const chosenId = (panel: ViewPanelChild) => JSON.stringify([savedId(panel), resourceKey(instance.resource)]);
  const requested = (panel: ViewPanelChild) => {
    if (!narrow) return chosen[chosenId(panel)] ?? saved[savedId(panel)] ?? panel.defaultOpen;
    if (choice !== undefined) return choice === panel.id;
    // Without a file, a workspace file view has only its tree to offer.
    return fileMode && !file && panel.defaultOpen;
  };
  const open: ViewPanelChild[] = [];
  for (const panel of panels) {
    if (requested(panel) && !open.some((other) => narrow || other.side === panel.side)) open.push(panel);
  }
  const toggle = (panel: ViewPanelChild) => {
    const next = open.includes(panel) ? undefined : panel;
    if (narrow) {
      setChoice(next?.id ?? null);
      return;
    }
    const peers = panels.filter((other) => other.side === panel.side);
    setChosen((previous) => ({
      ...previous,
      ...Object.fromEntries(peers.map((peer) => [chosenId(peer), peer === next])),
    }));
    workbench.panelMenuState.setSelection(peers.map(savedId), next && savedId(next));
  };
  return { ref, narrow, open, toggle };
};
