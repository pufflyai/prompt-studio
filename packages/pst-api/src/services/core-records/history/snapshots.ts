import type { RecordCursor } from "pst-api-contracts/extension-kernel";
import { ReadModelEngine } from "pstdio-records";
import { personalSessionSchema, personalWorkspaceSchema } from "../../personal-history/record-schemas";
import { requestHash } from "../../records/identity";
import { recordModelError } from "../../records/read-model-inputs";
import type { RecordsOwner } from "../../records/types";
import { historyOwnerKey } from "./identity";
import { createHistoryQueries } from "./queries";
import type { createHistorySessionReads } from "./session-reads";
import { watchAnchorSource } from "./shared-anchors";
import {
  createWorkspaceReadContext,
  sameWorkspacePrincipal,
  type WorkspaceReadPrincipal,
} from "./workspace-read-context";

type SnapshotInput = Parameters<typeof createHistorySessionReads>[0] & { exists(owner: RecordsOwner): boolean };
const sessionRow = (row: unknown) => {
  const parsed = personalSessionSchema.parse(row);
  return { ...parsed, usage_json: parsed.usage_json ?? null };
};
type Session = ReturnType<typeof sessionRow>;
type Workspace = ReturnType<typeof personalWorkspaceSchema.parse>;
const membership = (row: Session) =>
  row.workspace_id
    ? [
        {
          id: row.id,
          workspace_id: row.workspace_id,
          session_id: row.id,
          created_at: row.created_at,
          device: row.device,
        },
      ]
    : [];
const empty = () => ({
  sessions: [] as Session[],
  workspaces: [] as Workspace[],
  workspace_sessions: [] as ReturnType<typeof membership>,
});
type Snapshot = ReturnType<typeof empty>;
const appendRow = (kind: "sessions" | "workspaces", value: unknown, target: Snapshot) => {
  if (kind === "sessions") {
    const row = sessionRow(value);
    target.sessions.push(row);
    target.workspace_sessions.push(...membership(row));
  } else {
    const row = personalWorkspaceSchema.parse(value);
    if (!row.deleted_at) target.workspaces.push(row);
  }
};
const appendPages = async (
  input: SnapshotInput,
  projectId: string,
  scope: WorkspaceReadPrincipal,
  signal: AbortSignal,
  target: Snapshot,
  only?: "sessions" | "workspaces",
) => {
  const login = scope.login!;
  const queries = createHistoryQueries({
    owner: login,
    projectId,
    deviceId: login.deviceId,
    signal,
    records: input.records,
    relations: input.relations,
    deviceName: input.deviceName,
  });
  try {
    for (const kind of ["sessions", "workspaces"] as const) {
      if (only && only !== kind) continue;
      let after: RecordCursor | undefined;
      do {
        const page = await queries.remotePage(kind, after);
        signal.throwIfAborted();
        for (const source of page.rows) {
          appendRow(kind, source.row, target);
        }
        after = page.next ?? undefined;
      } while (after);
    }
  } finally {
    queries.close();
  }
};

const remember = (input: SnapshotInput, result: Snapshot) => {
  for (const row of result.sessions) {
    if (!row.project_id) continue;
    input.identity.remember("sessions", row.id, row.project_id);
    if (row.workspace_id) input.identity.remember("workspace_sessions", row.id, row.project_id);
  }
  for (const row of result.workspaces) input.identity.remember("workspaces", row.id, row.project_id);
};

// Check every source at delivery. An earlier project may change while a later one is read.
export const createHistorySnapshots = (input: SnapshotInput) => {
  const context = createWorkspaceReadContext(input);
  const visible = (id: string) => {
    const row = input.local.projects.get(id);
    return !!row && !row.deleted_at && input.projectWork.canRead(id) && !input.projectWork.blocked(id);
  };
  function* projects(projectId?: string) {
    if (projectId) {
      yield projectId;
      return;
    }
    let after: string | undefined;
    for (;;) {
      const page = input.local.projects.page(after, 200);
      if (!page.length) return;
      for (const row of page) yield row.id;
      after = page.at(-1)!.id;
    }
  }
  const load = (
    owner: RecordsOwner,
    scope: WorkspaceReadPrincipal,
    signal: AbortSignal,
    result: Snapshot,
    only?: "sessions" | "workspaces",
  ) => {
    const id = owner.projectId;
    return input.projectWork.run(
      id,
      async (active) => {
        const handle = await input.open({ ...owner, signal: active });
        const currentLinks = await watchAnchorSource(input, id, active);
        const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
        await appendPages(input, id, scope, active, result, only);
        return () =>
          visible(id) &&
          currentLinks() &&
          input.peek(owner) === handle &&
          clock === requestHash(ReadModelEngine.sourceClock(handle.store));
      },
      signal,
      { cancelOnFreeze: true },
    );
  };
  const collect = async (signal: AbortSignal, projectId?: string, only?: "sessions" | "workspaces") => {
    const scope = await context.principal(signal);
    if (!scope.login) return empty();
    const result = empty();
    const fences: Array<() => boolean> = [];
    for (const id of projects(projectId)) {
      if (!visible(id)) continue;
      const owner: RecordsOwner = {
        projectId: id,
        ownerId: "core",
        space: { type: "private", userId: historyOwnerKey(scope.login) },
      };
      if (!input.exists(owner)) continue;
      fences.push(await load(owner, scope, signal, result, only));
      if (scope.signal.aborted) return empty();
    }
    const current = await context.principal(signal);
    if (!sameWorkspacePrincipal(scope, current)) return empty();
    context.assertCurrent(scope, signal);
    if (!fences.every((valid) => valid())) throw recordModelError("model_read_stale");
    remember(input, result);
    return result;
  };
  const read = (projectId?: string, only?: "sessions" | "workspaces") =>
    context.run(undefined, (signal) => collect(signal, projectId, only));
  return {
    close: context.close,
    async visibleRevision(projectId: string) {
      const login = await input.identity.read();
      const identity = input.identity.revision;
      if (!login || !visible(projectId)) return { identity, rows: undefined };
      const userId = historyOwnerKey(login);
      const owner = { projectId, ownerId: "core" };
      const privateHandle = input.peek({ ...owner, space: { type: "private", userId } });
      const sharedHandle = input.peek(owner);
      return {
        identity,
        rows: requestHash([
          userId,
          privateHandle ? ReadModelEngine.sourceClock(privateHandle.store) : null,
          sharedHandle ? ReadModelEngine.sourceClock(sharedHandle.store) : null,
        ]),
      };
    },
    fullState: (projectId?: string) => read(projectId),
    sessions: async (projectId: string) => (await read(projectId, "sessions")).sessions,
    workspaces: async (projectId: string) => (await read(projectId, "workspaces")).workspaces,
    links: async (projectId: string) => (await read(projectId, "sessions")).workspace_sessions,
  };
};
