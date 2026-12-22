import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { WorkbenchCore } from "../../model";

const empty: ReadonlySet<string> = new Set();
const createOpenPlacementSource = (workbench: WorkbenchCore, enabled: boolean) => {
  const read = () => (enabled ? workbench.host.getOpenPlacementIds() : empty);
  return {
    getState: read,
    getInitialState: read,
    subscribe: (onChange: (ids: ReadonlySet<string>, previous: ReadonlySet<string>) => void) => {
      if (!enabled) return () => {};
      let previous = read();
      const notify = () => {
        const ids = read();
        const before = previous;
        previous = ids;
        onChange(ids, before);
      };
      const stopLayout = workbench.layout.store.subscribe(notify);
      const stopPages = workbench.pages.store.subscribe(notify);
      return () => {
        stopLayout();
        stopPages();
      };
    },
  };
};

export const useOpenPlacementIds = (workbench: WorkbenchCore, enabled = true) =>
  useStore(
    createOpenPlacementSource(workbench, enabled),
    useShallow((ids) => ids),
  );
