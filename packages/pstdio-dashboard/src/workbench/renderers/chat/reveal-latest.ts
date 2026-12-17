import type { WorkbenchCore } from "../../model";

// Only a reader already mounted for the destination needs to override saved scroll.
// A new conversation already opens at its latest message.
const listeners = new WeakMap<WorkbenchCore, Set<(id: string) => void>>();
export const revealLatestReply = (workbench: WorkbenchCore, id: string) => {
  for (const listener of listeners.get(workbench) ?? []) listener(id);
};
export const followRevealRequests = (workbench: WorkbenchCore, id: string, show: () => void) => {
  const current = listeners.get(workbench) ?? new Set<(id: string) => void>();
  listeners.set(workbench, current);
  const listener = (target: string) => {
    if (target === id) show();
  };
  current.add(listener);
  return () => {
    current.delete(listener);
  };
};
