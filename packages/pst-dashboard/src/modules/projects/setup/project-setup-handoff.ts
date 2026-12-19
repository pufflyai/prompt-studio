type Opening = "created" | "return";

// A desktop project may already have a workbench, or receive one after the picker closes.
export const createProjectSetupHandoff = () => {
  const pending = new Map<string, Opening>();
  const listeners = new Set<(projectId: string) => void>();
  return {
    hand(projectId: string, reason: Opening) {
      pending.set(projectId, reason);
      for (const listener of listeners) listener(projectId);
    },
    take(projectId: string) {
      const reason = pending.get(projectId);
      pending.delete(projectId);
      return reason;
    },
    subscribe(listener: (projectId: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

export type ProjectSetupHandoff = ReturnType<typeof createProjectSetupHandoff>;
