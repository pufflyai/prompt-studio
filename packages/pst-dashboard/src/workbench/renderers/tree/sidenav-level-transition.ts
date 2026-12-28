import { type AnimationEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../model";
import { resolveNavigationLevels } from "../../model/controllers/page-location/navigation-level";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

export type SidenavLevelDirection = "enter" | "leave";

/** Entering a deeper Sidenav level slides its rows in from the end edge; leaving slides them back from the start edge. */
export const sidenavLevelDirection = (previousDepth: number, depth: number): SidenavLevelDirection | undefined => {
  if (depth > previousDepth) return "enter";
  if (depth < previousDepth) return "leave";
  return undefined;
};

const useSidenavLevelDepth = (workbench: WorkbenchCore, enabled: boolean) => {
  const location = useWorkbenchStore(workbench.pages.store, (state) => state.location);
  const navigationLocation = useWorkbenchStore(workbench.pages.store, (state) => state.navigationLocation);
  const readDepth = () =>
    enabled
      ? resolveNavigationLevels({
          location,
          navigationLocation,
          pages: Object.values(workbench.pages.store.getState().pages),
          navigationTrees: workbench.navigationTrees,
        }).length
      : 0;
  return useSyncExternalStore(
    (listener) => {
      const subscription = workbench.navigationTrees.onDidChange(listener);
      return () => subscription.dispose();
    },
    readDepth,
    readDepth,
  );
};

/** The slide for a level change. It waits until the new level's rows have loaded, so it never slides an empty skeleton. */
export const useLevelTransition = (depth: number, loading: boolean, reduced = false) => {
  const previousDepth = useRef(depth);
  const pending = useRef<SidenavLevelDirection | undefined>(undefined);
  const container = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<SidenavLevelDirection>();
  useLayoutEffect(() => {
    const next = sidenavLevelDirection(previousDepth.current, depth);
    previousDepth.current = depth;
    if (reduced) {
      pending.current = undefined;
      setDirection(undefined);
      return;
    }
    if (next) pending.current = next;
    if (loading) {
      setDirection(undefined);
      return;
    }
    const slide = pending.current;
    if (!slide) return;
    pending.current = undefined;
    // A second step in the same direction reuses the CSS animation. Restart it without remounting focused rows.
    for (const animation of container.current?.getAnimations() ?? []) {
      if ("animationName" in animation && animation.animationName === `sidenav-level-${slide}`)
        animation.currentTime = 0;
    }
    setDirection(slide);
  }, [depth, loading, reduced]);
  return {
    depth,
    container,
    direction,
    onAnimationEnd: (event: Pick<AnimationEvent<HTMLElement>, "target" | "currentTarget">) => {
      // Row animations bubble; only the level slide itself ends the transition.
      if (event.target === event.currentTarget) setDirection(undefined);
    },
  };
};

const motionPreference = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
const subscribeToMotion = (listener: () => void) => {
  motionPreference?.addEventListener("change", listener);
  return () => motionPreference?.removeEventListener("change", listener);
};
const prefersReducedMotion = () => motionPreference?.matches ?? true;

export const useLevelMotion = (depth: number, loading: boolean) => {
  const reduced = useSyncExternalStore(subscribeToMotion, prefersReducedMotion, prefersReducedMotion);
  return useLevelTransition(depth, loading, reduced);
};

export const useSidenavLevelTransition = (workbench: WorkbenchCore, enabled: boolean, loading: boolean) =>
  useLevelMotion(useSidenavLevelDepth(workbench, enabled), loading);
