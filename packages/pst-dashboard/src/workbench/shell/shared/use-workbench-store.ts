import { useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { WorkbenchCore, WorkbenchStore } from "../../model";

export const useWorkbenchStore = <TState, TSlice>(store: WorkbenchStore<TState>, selector: (state: TState) => TSlice) =>
  useStore(store, selector);

const emptyStore = {
  getState: () => undefined,
  getInitialState: () => undefined,
  subscribe: () => () => {},
};

/** An absent view has no input owner; keep hook order without observing another view's state. */
export const useOptionalWorkbenchStore = <TState, TSlice>(
  store: WorkbenchStore<TState> | undefined,
  selector: (state: TState) => TSlice,
) => useStore(store ?? emptyStore, (state: TState | undefined) => (state === undefined ? undefined : selector(state)));

// A page switch publishes to multiple stores. Only redraw a consumer when its
// own selection changes, even when the owner layout has been recomposed.
export const usePanelSelection = <T>(
  workbench: WorkbenchCore,
  select: () => T,
  scope: "layout" | "composition" = "layout",
) => {
  const snapshot = useShallow(select);
  return useSyncExternalStore(
    (notify) => {
      const layout = workbench.layout.store.subscribe(notify);
      const pages = workbench.pages.store.subscribe(notify);
      const modes = workbench.modes.store.subscribe(notify);
      const preview = workbench.resources.preview.store.subscribe(notify);
      const composition = scope === "composition";
      const menus = composition && workbench.layout.menuStore.subscribe(notify);
      const commands = composition && workbench.commands.store.subscribe(notify);
      const context = composition && workbench.context.store.subscribe(notify);
      return () => {
        layout();
        pages();
        modes();
        preview();
        if (commands) commands();
        if (menus) menus();
        if (context) context();
      };
    },
    () => snapshot(undefined),
    () => snapshot(undefined),
  );
};
