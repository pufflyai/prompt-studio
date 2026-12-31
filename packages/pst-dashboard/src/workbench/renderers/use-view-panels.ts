import { resourceKey, type ViewContribution } from "@pstdio/sdk/extensions";
import { useHostStorage } from "@pstdio/ui";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { getWorkbenchRenderers, type ResourceRef, type WorkbenchPanelRenderInput } from "../model";
import { viewPanelStatePrefix } from "../model/controllers/panel-menus/panel-menu-state-controller";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";

export type ViewPanelChild = Extract<NonNullable<ViewContribution["content"]>[number], { kind: "panel" }>;

const narrowWidthPx = 580;
/** What panels that open by themselves leave for the body. Users can still open more. */
const roomyBodyPx = 320;
const defaultSize = { defaultPx: 320, minPx: 120 };
export const viewPanelSize = ({ size }: ViewPanelChild) => ({ ...defaultSize, ...size });

/** The panels that open by default and fit, in the order the view declares them. */
const fittingDefaults = (panels: ViewPanelChild[], width: number) => {
  let room = width - roomyBodyPx;
  const sides = new Set<string>();
  return panels.filter((panel) => {
    if (!panel.defaultOpen || sides.has(panel.side)) return false;
    room -= viewPanelSize(panel).defaultPx;
    if (room < 0) return false;
    sides.add(panel.side);
    return true;
  });
};

/** A narrow view has room for one panel at a time. That choice ends when the view widens. */
const useNarrowChoice = (panels: ViewPanelChild[]) => {
  const ref = useRef<HTMLDivElement>(null);
  const measured = useRef(0);
  const [narrow, setNarrow] = useState(false);
  // Counting them, rather than keeping the width, renders only when a panel starts or stops fitting.
  const [fitting, setFitting] = useState(Number.POSITIVE_INFINITY);
  const [choice, setChoice] = useState<string | null>();
  const measure = useEffectEvent((width: number) => {
    setNarrow(width <= narrowWidthPx);
    setFitting(fittingDefaults(panels, width).length);
    if (width > narrowWidthPx) setChoice(undefined);
  });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      // A hidden tab reports no width. It keeps the panels it had.
      if (width <= 0) return;
      measured.current = width;
      measure(width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // A panel's view can register after the first measurement.
  const declared = panels.map(({ id }) => id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: New panels need the count again.
  useLayoutEffect(() => {
    if (measured.current) measure(measured.current);
  }, [declared]);
  return { ref, narrow, fitting, choice, setChoice };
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

export const useViewPanelStorage = () => {
  const host = useHostStorage();
  if (host) return host;
  try {
    return globalThis.localStorage;
  } catch {
    // Sandboxed previews deny even reading the property. Keep choices in the mounted view.
    return undefined;
  }
};

/** The panels people last opened or closed in a view. The next resource there starts with them, in any page scope. */
const useLastPanels = (viewId: string, shown: string) => {
  const storage = useViewPanelStorage();
  const key = `view-panels-open:${viewId}`;
  const read = (): Record<string, boolean> => {
    try {
      return JSON.parse(storage?.getItem(key) ?? "{}");
    } catch {
      return {};
    }
  };
  // Only a starting point: a choice made in another tab must not change the panels of this one.
  const [start, setStart] = useState(() => ({ shown, open: read() }));
  if (start.shown !== shown) setStart({ shown, open: read() });
  const remember = (open: Record<string, boolean>) => storage?.setItem(key, JSON.stringify({ ...read(), ...open }));
  return [start.open, remember] as const;
};

/** Which of a view's panels are open: one per edge, or one in total while the view is narrow. */
export const useViewPanels = (
  input: WorkbenchPanelRenderInput,
  viewId: string,
  panels: ViewPanelChild[],
  resource: ResourceRef | undefined,
) => {
  const { workbench, instance } = input;
  const { ref, narrow, fitting, choice, setChoice } = useNarrowChoice(panels);
  const saved = useWorkbenchStore(workbench.panelMenuState.store, (state) => state.openByMenuId);
  // Saved choices follow the page scope of Main. A view that stays open beside it keeps its own.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const file = resource?.metadata?.workspaceFilePath;
  const workspaceFiles =
    resource?.type === "workspace" && Boolean(getWorkbenchRenderers(workbench).getFileRenderer(viewId)?.documentKey);
  const fileMode = narrow && workspaceFiles;
  useFileSelection(workbench, fileMode, file, resource?.id, setChoice);

  const savedId = (panel: ViewPanelChild) => `${viewPanelStatePrefix(instance.instanceId)}${viewId}:${panel.id}`;
  // Without a file, a workspace file view has only its tree to offer.
  const onlyTree = workspaceFiles && !file;
  const chosenId = (panel: ViewPanelChild) =>
    JSON.stringify([savedId(panel), resourceKey(instance.resource), onlyTree]);
  const [last, remember] = useLastPanels(viewId, JSON.stringify([instance.instanceId, resourceKey(instance.resource)]));
  const defaults = fittingDefaults(panels, Number.POSITIVE_INFINITY).slice(0, fitting);
  const requested = (panel: ViewPanelChild) => {
    if (narrow) return choice === undefined ? onlyTree && panel.defaultOpen : choice === panel.id;
    // Closing the tree beside a file does not close it where it is all there is.
    if (onlyTree && panel.defaultOpen) return chosen[chosenId(panel)] ?? true;
    // Choosing a file must not close the tree it was chosen from.
    const opensByDefault = defaults.includes(panel) || (workspaceFiles && Boolean(panel.defaultOpen));
    return chosen[chosenId(panel)] ?? saved[savedId(panel)] ?? last[panel.id] ?? opensByDefault;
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
    remember(Object.fromEntries(peers.map((peer) => [peer.id, peer === next])));
  };
  // A workspace's file tree chooses the document, so it takes the whole view. Other panels float over the body.
  return { ref, narrow, workspaceFiles, overlaid: narrow && !fileMode, open, toggle };
};
