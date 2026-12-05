import { useState, useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../model";
import { createStatusBarContextReader } from "./status-bar-context";

const createSelection = (workbench?: WorkbenchCore) => {
  const read = workbench && createStatusBarContextReader(workbench);
  let value: ReturnType<NonNullable<typeof read>>;
  let key: string | undefined;
  return {
    workbench,
    get() {
      const next = read?.();
      const nextKey = JSON.stringify(next);
      if (nextKey !== key) {
        value = next;
        key = nextKey;
      }
      return value;
    },
    subscribe(listener: () => void) {
      if (!workbench) return () => {};
      const stops = [workbench.pages.store, workbench.layout.store, workbench.focus.store].map((store) =>
        store.subscribe(listener),
      );
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
};

export const useStatusBarContext = (workbench?: WorkbenchCore) => {
  const [current, setCurrent] = useState(() => createSelection(workbench));
  let selection = current;
  if (current.workbench !== workbench) {
    selection = createSelection(workbench);
    setCurrent(selection);
  }
  return useSyncExternalStore(selection.subscribe, selection.get, selection.get);
};
