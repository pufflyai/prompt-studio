import type { ScopedHostApis } from "pstdio-extensions";

const rejectLinkMutation = async (): Promise<never> => {
  throw new Error("Anchor validators cannot mutate resource links.");
};

type LinkApis = {
  resources: Pick<ScopedHostApis["resources"], "addAnchors" | "removeAnchors" | "removed">;
  workspaces: ScopedHostApis["workspaces"];
  sessions: Pick<ScopedHostApis["sessions"], "create" | "addAnchors" | "removeAnchors" | "delete">;
};

export const restrictResourceLinkMutations = <T extends LinkApis>(apis: T) => ({
  ...apis,
  resources: {
    ...apis.resources,
    addAnchors: rejectLinkMutation,
    removeAnchors: rejectLinkMutation,
    removed: rejectLinkMutation,
  },
  workspaces: {
    ...apis.workspaces,
    create: rejectLinkMutation,
    addAnchors: rejectLinkMutation,
    removeAnchors: rejectLinkMutation,
    delete: rejectLinkMutation,
    cancel: rejectLinkMutation,
  },
  sessions: {
    ...apis.sessions,
    create: rejectLinkMutation,
    addAnchors: rejectLinkMutation,
    removeAnchors: rejectLinkMutation,
    delete: rejectLinkMutation,
  },
});
