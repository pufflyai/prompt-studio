import { createHash } from "node:crypto";
import { AutomationRequestError } from "./automation-error";
import type { AutomationRunRow, AutomationRunStorage } from "./automation-run-store";

export const MEMORY_RUN_RETENTION_MS = 24 * 60 * 60 * 1000;
const terminal = (status: AutomationRunRow["status"]) => !["queued", "running"].includes(status);
export const deterministicAutomationRunId = (input: {
  principalId: string;
  projectId: string;
  commandId: string;
  idempotencyKey: string;
}) =>
  createHash("sha256")
    .update(JSON.stringify([input.principalId, input.projectId, input.commandId, input.idempotencyKey]))
    .digest("hex");

const eventsFor = (run: AutomationRunRow, after: number) => {
  let previous = 0;
  return [
    { step: 1, type: "queued", at: run.created_at, payload: {} },
    { step: 2, type: "running", at: run.started_at, payload: {} },
    {
      step: 3,
      type: run.status,
      at: terminal(run.status) ? run.finished_at : null,
      payload: run.error_json ? { error: run.error_json } : {},
    },
  ]
    .flatMap((step) => {
      if (step.at === null) return [];
      previous = Math.max(Date.parse(step.at) * 4 + step.step, previous + 1);
      return [
        {
          cursor: previous,
          run_id: run.id,
          type: step.type,
          payload_json: step.payload as Record<string, unknown>,
          created_at: step.at,
        },
      ];
    })
    .filter((event) => event.cursor > after);
};

export const createMemoryAutomationRuns = (
  options: { now?: () => number; maxRuns?: number; assertOpen?: () => void } = {},
) => {
  const now = options.now ?? Date.now;
  const maxRuns = options.maxRuns ?? 1000;
  const runs = new Map<string, AutomationRunRow>();
  const admissions = new Map<string, { scope: string; at: number }>();
  let admissionCounter = 0;
  const prune = (before = now() - MEMORY_RUN_RETENTION_MS, makeRoom = false) => {
    const removed: { id: string }[] = [];
    const completed = [...runs.values()]
      .filter((run) => terminal(run.status))
      .sort((a, b) => Date.parse(a.finished_at!) - Date.parse(b.finished_at!));
    for (const run of completed) {
      if (Date.parse(run.finished_at!) > before && runs.size < maxRuns + (makeRoom ? 0 : 1)) break;
      runs.delete(run.id);
      removed.push({ id: run.id });
    }
    for (const [id, admission] of admissions) if (admission.at <= now() - 60_000) admissions.delete(id);
    return removed;
  };
  const get = (id: string) => {
    prune();
    const run = runs.get(id);
    return run ? structuredClone(run) : null;
  };
  const owned = (run: AutomationRunRow | null, owner: { projectId: string; extensionId: string }) =>
    run?.project_id === owner.projectId && run.principal_id === `extension:${owner.extensionId}`;

  return {
    createRun: async (input) => {
      options.assertOpen?.();
      prune();
      const id = deterministicAutomationRunId(input);
      const existing = runs.get(id);
      if (existing) return { run: structuredClone(existing), created: false };
      prune(undefined, true);
      if (runs.size >= maxRuns)
        throw new AutomationRequestError("automation_capacity_exceeded", "Too many active automation runs.", 429);
      const at = now();
      const run: AutomationRunRow = {
        id,
        project_id: input.projectId,
        principal_id: input.principalId,
        token_id: input.tokenId,
        command_id: input.commandId,
        idempotency_key: input.idempotencyKey,
        input_hash: input.inputHash,
        input_json: structuredClone(input.inputJson),
        status: "queued",
        result_json: null,
        error_json: null,
        created_at: new Date(at).toISOString(),
        started_at: null,
        finished_at: null,
      };
      runs.set(id, run);
      admissions.set(String(admissionCounter++), { scope: JSON.stringify([input.principalId, input.projectId]), at });
      return { run: structuredClone(run), created: true };
    },
    getRun: async (projectId, id) => {
      const run = get(id);
      return run?.project_id === projectId ? run : null;
    },
    getRunById: async (id) => get(id),
    getRunByIdempotency: async (input) => get(deterministicAutomationRunId(input)),
    countRecentRuns: async (input) => {
      prune();
      const scope = JSON.stringify([input.principalId, input.projectId]);
      return [...admissions.values()].filter((entry) => entry.scope === scope && entry.at >= Date.parse(input.since))
        .length;
    },
    claimQueuedRun: async (id) => {
      const run = runs.get(id);
      if (!run || run.status !== "queued") return null;
      run.status = "running";
      run.started_at = new Date(now()).toISOString();
      return structuredClone(run);
    },
    transitionRun: async (id, input) => {
      const run = runs.get(id);
      if (!run || terminal(run.status) || run.status === input.status) return null;
      run.status = input.status;
      if (input.status === "running") run.started_at = new Date(now()).toISOString();
      if (terminal(input.status)) run.finished_at = new Date(now()).toISOString();
      if (input.result !== undefined) run.result_json = structuredClone(input.result);
      if (input.error) run.error_json = structuredClone(input.error);
      const updated = structuredClone(run);
      prune();
      return updated;
    },
    listRunEvents: async (id, after = 0) => {
      const run = get(id);
      return run ? eventsFor(run, after) : [];
    },
    listQueuedRuns: async () => {
      prune();
      return structuredClone([...runs.values()].filter((run) => run.status === "queued"));
    },
    listActiveProjectRuns: async (id) =>
      [...runs.values()]
        .filter((run) => run.project_id === id && !terminal(run.status))
        .map(({ id: runId }) => ({ id: runId })),
    pruneTerminalRuns: async (before) => prune(Math.max(Date.parse(before), now() - MEMORY_RUN_RETENTION_MS)),
    recoverInterruptedRuns: async () => 0,
    getExtensionRun: async (owner, id) => {
      const run = get(id);
      return owned(run, owner) ? run! : undefined;
    },
    listExtensionRuns: async (owner, filter) => {
      prune();
      if (filter?.limit !== undefined && (!Number.isInteger(filter.limit) || filter.limit < 1 || filter.limit > 500))
        throw new Error("Automation activity needs a limit from 1 to 500");
      const values = [...runs.values()].filter(
        (run) =>
          owned(run, owner) &&
          (!filter?.status || filter.status.includes(run.status)) &&
          (!filter?.commandId || filter.commandId === run.command_id),
      );
      values.sort(
        (a, b) =>
          (a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) *
          (filter?.order === "newest" ? -1 : 1),
      );
      return structuredClone(values.slice(0, filter?.limit));
    },
  } satisfies AutomationRunStorage;
};
