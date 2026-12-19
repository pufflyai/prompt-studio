import type { RecordsService } from "../records/types";

export interface SharedProjectInfo {
  name?: string;
  gitRemote?: string;
  composition?: string;
}
const projectInfo = (value: Record<string, unknown> = {}) => ({
  name: typeof value.name === "string" ? value.name : undefined,
  gitRemote: typeof value.gitRemote === "string" ? value.gitRemote : undefined,
  ...(typeof value.composition === "string" && { composition: value.composition }),
});

/** Project description updates touch only supplied paths; local registry fields remain app-owned. */
export const createCoreProjectInfo = (records: RecordsService, signal?: AbortSignal) => {
  const owner = (projectId: string) => records.forOwner({ projectId, ownerId: "core", signal });
  const read = async (projectId: string) => projectInfo((await owner(projectId).get("project"))?.value);
  return {
    read,
    async write(projectId: string, value: SharedProjectInfo) {
      const set = Object.fromEntries(
        ["name", "gitRemote", "composition"].flatMap((key) => {
          const field = value[key as keyof SharedProjectInfo];
          if (field === undefined) return [];
          if (typeof field !== "string") throw new Error("Project information fields must be strings");
          return [[`/${key}`, field]];
        }),
      );
      await owner(projectId).commit({
        operationId: crypto.randomUUID(),
        edits: [{ id: "project", kind: "project", set }],
      });
    },
    watch(projectId: string, changed: (info: SharedProjectInfo) => void, signal?: AbortSignal) {
      return owner(projectId).watch(
        { kind: "project", where: { id: "project" }, limit: 1 },
        (window) => changed(projectInfo(window.rows[0]?.value)),
        { signal },
      );
    },
  };
};
