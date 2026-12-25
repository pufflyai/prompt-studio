import { setTimeout as delay } from "node:timers/promises";
import {
  defineCommand,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { workQueue } from "../cloud-records";
import { runDeps } from "./context";
import { changed } from "./events";
import { RecoveryBudgetExhausted, recoveryOrder } from "./recovery-budget";
import { collectLog } from "./run-result";
import { readRun, runSlot, saveRun } from "./run-store";
import type { RunCollectionDeps } from "./runs";

type LogIntent = { runId: string; jobId?: string; missingUntil?: number };
const intents = (store: ExtensionStorageApi) => workQueue<LogIntent>(store, "pending-run-logs");
export async function rememberRunLog(store: ExtensionStorageApi, runId: string, waitForUpload = false) {
  await intents(store).reserve(runId, {
    runId,
    ...(waitForUpload ? { missingUntil: Date.now() + 30_000 } : {}),
  });
}

export async function collectSavedRunLog(deps: RunCollectionDeps, runId: string, signal?: AbortSignal) {
  const initial = await readRun(deps.store, runId);
  if (!initial.summary) throw new Error("Save the test result before collecting its log.");
  // Only timeout recovery owns independent backfill. A legacy launch error can
  // belong to a still-running accepted request; attaching a log would fabricate
  // the old collector's finalized-result evidence used by claim reconciliation.
  if (initial.summary.status !== "timed_out") throw new Error("Log backfill requires a saved timed-out result.");
  let log = initial.summary.logPath ? { logPath: null, tail: "" } : await collectLog(deps, runId, signal, true);
  const deadline = (await intents(deps.store).lookup(runId))?.missingUntil ?? 0;
  while (!initial.summary.logPath && !log.logPath && Date.now() < deadline) {
    await delay(Math.min(3000, deadline - Date.now()), undefined, { signal });
    log = await collectLog(deps, runId, signal, true);
  }
  // Cleanup can already have released the workspace. Only enrich the saved result.
  while (log.logPath) {
    const current = await runSlot(deps.store, runId);
    const record = current.run;
    if (!current.row || record?.summary?.status !== "timed_out" || record.summary.logPath) break;
    const saved = await saveRun(current, {
      ...record,
      summary: { ...record.summary, logPath: log.logPath, tail: log.tail },
    });
    if (saved) break;
  }
  await forgetRunLog(deps.store, runId);
}

async function forgetRunLog(store: ExtensionStorageApi, runId: string) {
  const pending = intents(store);
  const intent = await pending.lookup(runId);
  if (intent) await pending.releaseMatching(runId, intent);
}

export const collectRunLog = defineCommand({
  id: "runs.collect-log",
  title: l10n("remote-testing.collect-remote-test-result", "Collect remote test result"),
  automation: true,
  mutating: true,
  params: { runId: params.text({ label: l10n("remote-testing.run-id", "Run ID"), required: true }) },
  async run(ctx, { runId }) {
    await collectSavedRunLog(await runDeps(ctx, { runId }), runId, ctx.signal);
    await Promise.resolve()
      .then(() => ctx.events.emit(changed, {}))
      .catch(() => {});
    return { runId };
  },
});

type LogContext = Pick<ExtensionContextBase, "automation" | "storage" | "logger">;
type Job = NonNullable<Awaited<ReturnType<LogContext["automation"]["get"]>>>;
const incomplete = (job: Job) => !["queued", "running"].includes(job.status);

export async function enqueueRunLog(ctx: LogContext, runId: string) {
  const summary = (await readRun(ctx.storage, runId)).summary;
  if (summary?.status !== "timed_out") {
    // A prepared timeout intent may have lost to a finalized result. Keep an
    // intent whose result is not saved yet, but retire superseded log work.
    if (summary) await forgetRunLog(ctx.storage, runId);
    return;
  }
  await rememberRunLog(ctx.storage, runId);
  const pending = intents(ctx.storage);
  while (true) {
    const current = await pending.open(runId);
    if (!current) return;
    const latest = (await readRun(ctx.storage, runId)).summary;
    if (!latest) return;
    if (latest.status !== "timed_out") {
      await pending.release(current);
      return;
    }
    const priorId = current.value.jobId;
    const prior = priorId ? await ctx.automation.get(priorId) : undefined;
    if (prior && !incomplete(prior)) return;
    const job = await ctx.automation.enqueue({
      command: collectRunLog.ref,
      input: { params: { runId } },
      key: `remote-tests:log:${runId}:${priorId ?? "first"}`,
    });
    if (!(await pending.revise(current, { ...current.value, jobId: job.id })) || incomplete(job)) continue;
    return;
  }
}

export async function resumeRunLogs(ctx: LogContext) {
  for (const intent of await recoveryOrder(
    ctx.storage,
    "log",
    await intents(ctx.storage).entries(),
    (item) => item.runId,
  )) {
    try {
      await enqueueRunLog(ctx, intent.runId);
    } catch (error) {
      if (error instanceof RecoveryBudgetExhausted) break;
      ctx.logger.error(`Could not collect log for run ${intent.runId}: ${String(error)}`);
    }
  }
}
