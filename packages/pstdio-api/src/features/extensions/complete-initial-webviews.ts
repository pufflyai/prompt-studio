import { existsSync } from "node:fs";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  createPreparationScope,
  preparedRevisionState,
  readAcceptedRevision,
} from "pstdio-extensions";
import { matchingReleaseRevision } from "./accepted-webview-output";
import type { LoadedExtensionSnapshot } from "./extension-runtime";
import type { createBuildReporters } from "./extension-webview-build-reporters";
import {
  expectedWebviewBuildSource,
  failedWebviewIds,
  type InstalledSourceWithManifest,
} from "./extension-webview-build-runner";
import { type CheckOwner, joinPreparationDependencies } from "./pending-webview-checks";
import { validateExtensionWebviews } from "./validate-extension-webviews";

// Initial raw-source enablement has accepted runtime callbacks but no frontend set yet.
// Complete that set with the same batch used by installation. Later checks keep the
// same batch identity instead of rebuilding unchanged siblings with singleton identities.
type InitialWebviewInput = {
  current: { row: InstalledSourceWithManifest; snapshot: LoadedExtensionSnapshot };
  loadCurrent: () => Promise<{ row: InstalledSourceWithManifest; snapshot: LoadedExtensionSnapshot } | null>;
  reportResult: ReturnType<typeof createBuildReporters>["reportResult"];
  retirePriorAttempts: () => void;
  signal: AbortSignal;
};
const complete = async (input: InitialWebviewInput) => {
  const { row, snapshot } = input.current;
  const previous = await readAcceptedRevision(
    row.source_path,
    snapshot.loaded.preparedRevision?.extensionApiMode ?? legacyExtensionApi,
  );
  if (!previous || previous.id !== snapshot.loaded.preparedRevision?.id) return false;
  input.retirePriorAttempts();
  // A handled check may retain its previous complete output after a rejected candidate.
  const retained = previous.webviews !== undefined;
  const reportFailure = async (error: unknown) => {
    input.signal.throwIfAborted();
    if (previous.webviews) await diagnoseRejectedBatch(input, Object.keys(previous.webviews), error);
    input.signal.throwIfAborted();
    return retained;
  };
  const loaded = { ...snapshot.loaded, preparedRevision: { ...previous } };
  const validate = async () => {
    const release = await matchingReleaseRevision(row.source_path, previous);
    if (release) loaded.preparedRevision.webviews = release.webviews;
    else await validateExtensionWebviews(loaded, row.source_path, row.install_name, input.signal);
  };
  try {
    await validate();
  } catch (error) {
    // Initial failures use per-view feedback; a rejected update retains its complete set.
    return reportFailure(error);
  }
  const unchanged = retained && preparedRevisionState(previous) === preparedRevisionState(loaded.preparedRevision);
  const recoveringViews = failedWebviewIds(row);
  if (unchanged && !recoveringViews.length) {
    const current = await input.loadCurrent();
    input.signal.throwIfAborted();
    if (!isSameSource(input, current)) return retained;
    return true;
  }
  if (
    !(await reportViews(
      input,
      Object.entries(loaded.preparedRevision.webviews!)
        .filter(([id]) => !unchanged || recoveringViews.includes(id))
        .map(([id, artifact]) => [id, { status: "success", artifact }]),
    ))
  )
    return retained;
  input.signal.throwIfAborted();
  // Reporting may await database ownership. Reinspect the whole set afterwards so an
  // external dependency edit during that wait cannot complete the earlier identity.
  const state = preparedRevisionState(loaded.preparedRevision);
  try {
    await validate();
  } catch (error) {
    return reportFailure(error);
  }
  const current = await input.loadCurrent();
  input.signal.throwIfAborted();
  if (preparedRevisionState(loaded.preparedRevision) !== state || !isSameSource(input, current))
    return reportFailure(new Error("Extension webviews changed while recording their build results."));
  await acceptPreparedRevision(row.source_path, loaded.preparedRevision, {
    expectedState: preparedRevisionState(previous),
    signal: input.signal,
  });
  return true;
};

// Diagnose a rejected batch without publishing singleton outputs. The accepted
// pages must continue to refer to one complete build until the entire batch passes.
const diagnoseRejectedBatch = async (input: InitialWebviewInput, ids: string[], error: unknown) => {
  const { row, snapshot } = input.current;
  const isolate = ids.length > 1 && existsSync(join(row.source_path, "package.json"));
  const recovering = failedWebviewIds(row);
  for (const id of ids) {
    input.signal.throwIfAborted();
    const diagnose = async (): Promise<ViewResult | undefined> => {
      let failure = error;
      if (isolate) {
        const loaded = { ...snapshot.loaded, preparedRevision: { ...snapshot.loaded.preparedRevision! } };
        try {
          await validateExtensionWebviews(loaded, row.source_path, row.install_name, input.signal, id);
          const artifact = loaded.preparedRevision.webviews?.[id];
          return artifact && recovering.includes(id) ? { status: "success", artifact } : undefined;
        } catch (cause) {
          input.signal.throwIfAborted();
          failure = cause;
        }
      }
      return { status: "failure", error: failure instanceof Error ? failure : new Error(String(failure)) };
    };
    if (!(await reportView(input, id, diagnose))) return;
  }
};

const isSameSource = (
  input: Pick<InitialWebviewInput, "current">,
  current: Awaited<ReturnType<InitialWebviewInput["loadCurrent"]>>,
) =>
  current?.row.source_path === input.current.row.source_path &&
  current.row.source_hash === input.current.row.source_hash &&
  current.snapshot.loaded.preparedRevision?.id === input.current.snapshot.loaded.preparedRevision?.id &&
  current.snapshot.loadKey === input.current.snapshot.loadKey;
type ViewResult = Parameters<InitialWebviewInput["reportResult"]>[2];
const reportViews = async (input: InitialWebviewInput, results: [string, ViewResult][]) => {
  for (const [id, result] of results) if (!(await reportView(input, id, () => result))) return false;
  return true;
};

const reportView = async (
  input: InitialWebviewInput,
  id: string,
  check: () => ViewResult | undefined | Promise<ViewResult | undefined>,
) => {
  const { row } = input.current;
  while (!input.signal.aborted) {
    const current = await input.loadCurrent();
    input.signal.throwIfAborted();
    if (!isSameSource(input, current)) return false;
    // Dependencies outside the load key can change during sibling reports or a write retry.
    const result = await check();
    input.signal.throwIfAborted();
    if (!result) break;
    const outcome = await input.reportResult(row.id, id, result, expectedWebviewBuildSource(current!.row));
    input.signal.throwIfAborted();
    if (outcome === "failed") throw new Error(`Could not record webview build result: ${id}`);
    if (outcome === "obsolete") return false;
    if (outcome !== "reported") continue;
    if (result.status === "success" && (await check())?.status === "failure") continue;
    break;
  }
  return true;
};

export const completeInitialWebviews = async (
  input: Omit<InitialWebviewInput, "signal"> & { activeBuilds: Set<AbortController> },
) => {
  const controller = new AbortController();
  input.activeBuilds.add(controller);
  try {
    return await complete({ ...input, signal: controller.signal });
  } finally {
    input.activeBuilds.delete(controller);
  }
};

export const createInitialWebviewCompletion = (activeBuilds: Set<AbortController>) => {
  type Result = { current: InitialWebviewInput["current"] | null; handled: boolean; retry?: boolean };
  type Job = CheckOwner & { started: boolean; owners: CheckOwner[]; work: Promise<Result> };
  const running = new Map<string, Job>();
  const enqueue = (input: Omit<InitialWebviewInput, "signal">) => {
    const caller = createPreparationScope();
    const key = `${input.current.row.source_path}\0${input.current.snapshot.loadKey}`;
    let job = running.get(key);
    if (!job || job.started) {
      const previous = job;
      let created: Job;
      const run = () =>
        caller.run(async () => {
          created.started = true;
          const current = await input.loadCurrent();
          if (!current) return { current: null, handled: false };
          // Release the old admission before joining another key. Holding both
          // could deadlock during A → B → A source changes.
          if (!isSameSource(input, current)) return { current, handled: false, retry: true };
          const handled = await completeInitialWebviews({ ...input, current, activeBuilds });
          const latest = await input.loadCurrent();
          return { current: latest, handled, retry: latest !== null && !isSameSource(input, latest) };
        });
      // A later freshness check must run after the active validation. Callers can
      // share an unstarted continuation, whose inputs are loaded only when it runs.
      const work = (previous ? previous.work.then(run, run) : Promise.resolve().then(run)).finally(() => {
        created.settled = true;
        if (running.get(key) === created) running.delete(key);
        caller.dispose();
      });
      created = {
        scope: caller,
        work,
        started: false,
        settled: false,
        owners: previous?.owners.filter((owner) => !owner.settled) ?? [],
      };
      created.owners.push(created);
      job = created;
      running.set(key, job);
    }
    if (caller === job.scope)
      return joinPreparationDependencies(
        caller,
        job.owners.filter((owner) => owner !== job),
        job.work,
      );
    return joinPreparationDependencies(caller, job.owners, job.work).finally(() => caller.dispose());
  };
  return async (input: Omit<InitialWebviewInput, "signal">) => {
    let current = input.current;
    while (true) {
      const result = await enqueue({ ...input, current });
      if (!result.retry || !result.current) return result;
      current = result.current;
    }
  };
};
