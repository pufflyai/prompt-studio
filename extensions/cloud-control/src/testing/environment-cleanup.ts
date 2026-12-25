import {
  defineCommand,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { workQueue } from "../cloud-records";
import { recoveryApi } from "./cloud-runner";
import { resumeUnfinishedCollection } from "./collection";
import { type Api, canRetryControllerRequest, waitForControllerPoll } from "./connection";
import { ownsEnvironment, readEnvironment, releaseEnvironment, stopEnvironment, stoppingOrEnded } from "./environments";
import { changed, notifyRunChange } from "./events";
import { handoffLegacyRun, recoverLegacyClaims } from "./legacy-claims";
import { budgetedRecovery, RecoveryBudgetExhausted, recoveryOrder } from "./recovery-budget";
import { resumeRunLogs } from "./run-log";
import { runSlot } from "./run-store";
import { recoverSetupClaims } from "./setup-claims";
import { hasRecoverableCreations, recoverWorkspaceCreations } from "./workspace-creation";

export interface EnvironmentCleanupInput {
  environmentId: string;
  runId: string;
  stop: boolean;
  orphan?: boolean;
}
type CleanupIntent = EnvironmentCleanupInput & { jobId?: string; afterTimeout?: boolean };
const cleanupId = (input: EnvironmentCleanupInput) => `${input.runId}:${input.environmentId}`;
const cleanupIntents = (store: ExtensionStorageApi) => workQueue<CleanupIntent>(store, "environment-cleanups");

export async function rememberEnvironmentCleanup(
  store: ExtensionStorageApi,
  input: EnvironmentCleanupInput,
  afterTimeout = false,
) {
  await cleanupIntents(store).reserve(cleanupId(input), {
    ...input,
    ...(afterTimeout ? { afterTimeout: true } : {}),
  });
}

export async function hasEnvironmentCleanup(store: ExtensionStorageApi, input: EnvironmentCleanupInput) {
  return Boolean(await cleanupIntents(store).lookup(cleanupId(input)));
}

async function cleanupResultState(store: ExtensionStorageApi, input: EnvironmentCleanupInput) {
  const intent = await cleanupIntents(store).lookup(cleanupId(input));
  if (!intent?.afterTimeout) return "ready";
  const run = (await runSlot(store, input.runId)).run;
  if (!run?.summary) return "wait";
  return run.summary.status === "timed_out" ? "ready" : "skip";
}

async function forgetCleanup(store: ExtensionStorageApi, input: EnvironmentCleanupInput) {
  const intents = cleanupIntents(store);
  const current = await intents.lookup(cleanupId(input));
  if (current) await intents.releaseMatching(cleanupId(input), current);
}

async function stillOwnsCleanup(store: ExtensionStorageApi, input: EnvironmentCleanupInput) {
  if (!(await ownsEnvironment(store, input.environmentId, input.runId))) return false;
  return !input.orphan || !(await handoffLegacyRun(store, input.environmentId, input.runId));
}

export async function cleanupRunEnvironment(
  deps: { api: Api; store: ExtensionStorageApi },
  input: EnvironmentCleanupInput,
  signal?: AbortSignal,
) {
  // Keep ownership through the remote stop, including delayed or resumed cleanup.
  while (true) {
    signal?.throwIfAborted();
    if (!(await stillOwnsCleanup(deps.store, input))) return { stopped: false };
    const resultState = await cleanupResultState(deps.store, input);
    if (resultState === "wait") return { stopped: false, deferred: true };
    if (resultState === "skip") return { stopped: false };
    if (!input.stop) break;
    try {
      const environment = await readEnvironment(deps.api, input.environmentId, signal);
      if (!(await stillOwnsCleanup(deps.store, input))) return { stopped: false };
      if (stoppingOrEnded(environment.state)) break;
      const observed = await stopEnvironment(deps.api, input.environmentId, signal);
      // Provisioning can return to the queue during cancellation. Keep
      // the cleanup intent and ownership for the next recovery sweep.
      if (!stoppingOrEnded(observed.state)) return { stopped: false, deferred: true };
      break;
    } catch (error) {
      signal?.throwIfAborted();
      if (!canRetryControllerRequest(error)) throw error;
    }
    await waitForControllerPoll(signal);
  }
  await releaseEnvironment(deps.store, input.environmentId, input.runId);
  return { stopped: input.stop };
}

export const cleanupEnvironmentCommand = defineCommand({
  id: "environments.cleanup-run",
  title: l10n("remote-testing.stop-test-environment", "Stop test environment"),
  automation: true,
  mutating: true,
  params: {
    environmentId: params.text({ label: l10n("remote-testing.environment-id", "Environment ID"), required: true }),
    runId: params.text({ label: l10n("remote-testing.run-id", "Run ID"), required: true }),
    orphan: params.boolean({
      label: l10n("remote-testing.recover-interrupted-setup", "Recover interrupted setup"),
      default: false,
    }),
    stop: params.boolean({
      label: l10n("remote-testing.stop-test-environment", "Stop test environment"),
      default: false,
    }),
  },
  async run(ctx, input) {
    const result = await cleanupRunEnvironment(
      { api: await recoveryApi(ctx, input.runId), store: ctx.storage },
      {
        ...input,
        stop: input.stop === true,
        ...(input.orphan ? { orphan: true } : {}),
      },
      ctx.signal,
    );
    if (!result.deferred) await forgetCleanup(ctx.storage, { ...input, stop: input.stop === true });
    await Promise.resolve()
      .then(() => ctx.events.emit(changed, {}))
      .catch(() => {});
    return result;
  },
});

export async function enqueueEnvironmentCleanup(
  ctx: Pick<ExtensionContextBase, "automation" | "logger" | "storage">,
  input: EnvironmentCleanupInput,
) {
  try {
    // This atomic write is not a cancelled read. Persist before admission so both
    // a lost queue reply and a restart before the worker body can be recovered.
    await rememberEnvironmentCleanup(ctx.storage, input);
    const first = await ctx.automation.enqueue({
      command: cleanupEnvironmentCommand.ref,
      input: { params: { ...input } },
      key: `remote-tests:cleanup:${input.runId}:${input.environmentId}:first`,
    });
    // First admission precedes cancellation-sensitive reads. A terminal replay
    // follows the same bounded generation recovery as the scheduled sweep.
    if (resumableCleanup(first)) await resumeCleanup(budgetedRecovery(ctx, "cleanup"), cleanupId(input), first);
  } catch (error) {
    if (error instanceof RecoveryBudgetExhausted) return;
    reportCleanupQueueError(ctx, input, error);
    throw error;
  }
}

function reportCleanupQueueError(
  ctx: Pick<ExtensionContextBase, "logger">,
  input: EnvironmentCleanupInput,
  error: unknown,
) {
  try {
    ctx.logger.error(
      `Could not queue cleanup for environment ${input.environmentId} (run ${input.runId}): ${error instanceof Error ? error.message : String(error)}`,
    );
  } catch {}
}

type CleanupJob = NonNullable<Awaited<ReturnType<ExtensionContextBase["automation"]["get"]>>>;
const resumableCleanup = (job: CleanupJob) => !["queued", "running"].includes(job.status);
const keepCleanupJob = (job: CleanupJob | undefined) => job && !resumableCleanup(job);

async function priorCleanupJob(
  ctx: Pick<ExtensionContextBase, "automation">,
  priorId?: string,
  knownFirst?: CleanupJob,
) {
  if (priorId === knownFirst?.id) return knownFirst;
  return priorId ? ctx.automation.get(priorId) : undefined;
}

async function resumeCleanup(
  ctx: Pick<ExtensionContextBase, "automation" | "storage">,
  id: string,
  knownFirst?: CleanupJob,
) {
  const intents = cleanupIntents(ctx.storage);
  while (true) {
    const current = await intents.open(id);
    if (!current) return;
    const { environmentId, runId, stop, orphan, jobId } = current.value;
    const priorId = jobId ?? knownFirst?.id;
    const claim = await workQueue<{ runId: string }>(ctx.storage, "environment-claims").lookup(environmentId);
    if (claim?.runId !== runId) {
      await intents.release(current);
      return;
    }
    const resultState = await cleanupResultState(ctx.storage, current.value);
    if (resultState === "wait") return;
    if (resultState === "skip") {
      await intents.release(current);
      return;
    }
    const prior = await priorCleanupJob(ctx, priorId, knownFirst);
    if (keepCleanupJob(prior)) return;
    const job = await ctx.automation.enqueue({
      command: cleanupEnvironmentCommand.ref,
      input: { params: { environmentId, runId, stop, ...(orphan ? { orphan: true } : {}) } },
      key: `remote-tests:cleanup:${runId}:${environmentId}:${priorId ?? "first"}`,
    });
    const saved = await intents.revise(current, { ...current.value, jobId: job.id });
    if (!saved || resumableCleanup(job)) continue;
    return;
  }
}

export async function resumeEnvironmentCleanups(
  ctx: Pick<ExtensionContextBase, "automation" | "logger" | "storage"> &
    Partial<Pick<ExtensionContextBase, "connections" | "projectId">>,
  options: { admitCreationRecovery?: boolean } = {},
) {
  if (options.admitCreationRecovery !== false && ctx.connections && ctx.projectId)
    await admitWorkspaceCreationRecovery(ctx).catch((error) =>
      ctx.logger.warn(`Could not queue workspace creation recovery: ${String(error)}`),
    );
  await recoverLegacyClaims(ctx).catch((error) =>
    ctx.logger.warn(`Could not reconcile legacy workspace claims: ${String(error)}`),
  );
  await recoverSetupClaims(ctx);
  for (const intent of await recoveryOrder(
    ctx.storage,
    "cleanup",
    await cleanupIntents(ctx.storage).entries(),
    cleanupId,
  )) {
    try {
      await resumeCleanup(budgetedRecovery(ctx, "cleanup"), cleanupId(intent));
    } catch (error) {
      if (error instanceof RecoveryBudgetExhausted) break;
      reportCleanupQueueError(ctx, intent, error);
    }
  }
  await resumeRunLogs(budgetedRecovery(ctx, "log"));
  await resumeUnfinishedCollection(budgetedRecovery(ctx, "collector"));
}

async function admitWorkspaceCreationRecovery(ctx: Pick<ExtensionContextBase, "storage" | "automation">) {
  if (!(await hasRecoverableCreations(ctx.storage))) return;
  await ctx.automation.enqueue({
    command: recoverEnvironmentCleanup.ref,
    input: { params: {} },
    key: `remote-tests:recover-workspace-creations:${Math.floor(Date.now() / 60_000)}`,
  });
}

export const recoverEnvironmentCleanup = defineCommand({
  id: "environments.resume-cleanup",
  title: l10n("remote-testing.resume-environment-cleanup", "Resume environment cleanup"),
  automation: true,
  mutating: true,
  async run(ctx) {
    await resumeEnvironmentCleanups(ctx, { admitCreationRecovery: false });
    if (await recoverWorkspaceCreations(ctx)) await notifyRunChange({ changed: () => ctx.events.emit(changed, {}) });
    return { checked: true };
  },
});
