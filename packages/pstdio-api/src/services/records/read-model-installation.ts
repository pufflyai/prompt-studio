import type { RecordModelBinding, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import { ReadModelEngine } from "pstdio-records";
import type { RecordReadModelController } from "./read-model-controller";
import { ownRecordModelDeclarations } from "./read-model-declarations";
import { recordModelError } from "./read-model-inputs";
import { checkAdmittedRecordModelRevision, checkRecordModelRevision } from "./read-model-revisions";
import {
  boundRecordModelOwner,
  type RecordModelDeclarationSnapshot,
  type RecordReadModelManagerInput,
} from "./read-model-types";
import type { RecordsOwner } from "./types";

export interface RecordModelInstallationScope {
  owner: RecordsOwner;
  /** One transferred immutable candidate copy; this is never an admitted-source recapture. */
  capture(signal?: AbortSignal): Promise<RecordModelDeclarationSnapshot>;
}
type Prepared = Awaited<ReturnType<RecordReadModelController["prepare"]>> & { owner: RecordsOwner };
interface Entry {
  owner: RecordsOwner;
  controller: RecordReadModelController;
  snapshot: RecordModelDeclarationSnapshot;
  catalog: ReturnType<RecordReadModelController["prepareCatalog"]>;
}
const ownerKey = (owner: RecordsOwner) => JSON.stringify(boundRecordModelOwner(owner));
const bundleKey = (owner: RecordsOwner, bundle: string) => JSON.stringify([ownerKey(owner), bundle]);
const failuresOf = async (jobs: readonly (Promise<unknown> | undefined)[]) =>
  (await Promise.allSettled(jobs)).flatMap((result) => (result.status === "rejected" ? [result.reason] : []));

/** Host-only installer capability. It never publishes the actual runtime or exposes candidate bindings publicly. */
export const beginRecordModelInstallation = async (
  input: RecordReadModelManagerInput,
  scopes: readonly RecordModelInstallationScope[],
  readyController: (owner: RecordsOwner, signal?: AbortSignal) => Promise<RecordReadModelController>,
  options: { signal?: AbortSignal } = {},
) => {
  if (!scopes.length || scopes.some(({ owner }) => owner.projectId !== scopes[0]!.owner.projectId))
    throw recordModelError("model_input_invalid", "An installation requires one project");
  const targets = scopes.map(({ owner, capture }) => ({
    owner: { ...boundRecordModelOwner(owner), signal: owner.signal },
    capture,
  }));
  if (new Set(targets.map(({ owner }) => ownerKey(owner))).size !== targets.length)
    throw recordModelError("model_input_invalid", "Duplicate installation owner");
  const controllers: RecordReadModelController[] = [];
  for (const { owner } of targets) controllers.push(await readyController(owner, options.signal));
  const interrupt = new AbortController();
  const active = AbortSignal.any([
    interrupt.signal,
    ...[options.signal, ...targets.map(({ owner }) => owner.signal), ...controllers.map((c) => c.signal)].filter(
      (signal): signal is AbortSignal => !!signal,
    ),
  ]);
  const entries: Entry[] = [];
  const prepared = new Map<RecordModelBinding, Prepared>();
  const jobs = new Set<Promise<unknown>>();
  let attempt: Awaited<ReturnType<typeof ReadModelEngine.beginInstallation>> | undefined;
  let closeJob: Promise<void> | undefined;
  let startJob: Promise<void> = Promise.resolve();
  let sealed = false;
  let readied = false;
  let published = false;
  const detach: (() => unknown)[] = [];
  const check = () => {
    active.throwIfAborted();
    for (const entry of entries) {
      entry.controller.check(entry.owner, active);
      checkRecordModelRevision(input, entry.owner, { runtime: entry.snapshot.revision, inputs: {} });
    }
    for (const item of prepared.values())
      entries
        .find((entry) => ownerKey(entry.owner) === ownerKey(item.owner))!
        .controller.assertPrepared(item.owner, item.binding);
  };
  const checkAdmitted = () => {
    check();
    for (const entry of entries) checkAdmittedRecordModelRevision(input, entry.owner, entry.snapshot.revision);
  };
  const close = () => {
    if (closeJob) return closeJob;
    closeJob = Promise.resolve().then(async () => {
      await startJob.catch(() => {});
      await Promise.allSettled([...jobs]);
      const failures = await failuresOf([Promise.resolve().then(() => attempt?.close())]);
      failures.push(...(await failuresOf([...prepared.values()].map((item) => item.close()))));
      failures.push(...(await failuresOf(entries.map((entry) => entry.snapshot.close()))));
      for (const stop of detach) stop();
      if (failures.length) throw new AggregateError(failures, "Model installation cleanup failed");
    });
    interrupt.abort(recordModelError("model_closed"));
    return closeJob;
  };
  const abort = () => {
    void close().catch(() => {});
  };
  active.addEventListener("abort", abort, { once: true });
  detach.push(() => active.removeEventListener("abort", abort));
  try {
    for (const controller of controllers) detach.push(controller.ownResource(close));
  } catch (error) {
    await close();
    throw error;
  }
  startJob = (async () => {
    for (const [index, target] of targets.entries()) {
      active.throwIfAborted();
      const captured = await target.capture(active);
      let snapshot: RecordModelDeclarationSnapshot;
      try {
        snapshot = ownRecordModelDeclarations(captured);
      } catch (error) {
        await captured.close();
        throw error;
      }
      const controller = controllers[index]!;
      const entry = { owner: target.owner, controller, snapshot, catalog: undefined as Entry["catalog"] | undefined };
      try {
        entry.catalog = controller.prepareCatalog(snapshot);
      } catch (error) {
        await snapshot.close();
        throw error;
      }
      entries.push({ ...entry, catalog: entry.catalog });
    }
    check();
    attempt = await ReadModelEngine.beginInstallation(
      entries.map((entry) => ({
        engine: entry.controller.engine,
        owner: entry.owner.ownerId,
        bundles: entry.snapshot.bundles.map((bundle) => bundle.id),
        source: entry.snapshot.revision,
      })),
      { check, checkAdmitted, signal: active },
    );
  })();
  try {
    await startJob;
    check();
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Model installation and cleanup failed");
    }
    throw error;
  }
  const requireAttempt = () => {
    if (!attempt || closeJob) throw recordModelError("model_closed");
    return attempt;
  };
  return {
    /** Child bindings borrow this installation's declaration lease and are closed before that lease. */
    async prepare(owner: RecordsOwner, request: Parameters<RecordReadModels["prepare"]>[0]) {
      check();
      if (sealed) throw recordModelError("model_closed", "Installation preparation is sealed");
      const entry = entries.find((entry) => ownerKey(entry.owner) === ownerKey(owner));
      if (!entry) throw recordModelError("model_input_invalid", "Owner is outside this installation");
      const job = entry.controller.track(
        (async () => {
          const result = await entry.controller.prepare(owner, request, active, async () => ({
            ...entry.snapshot,
            async close() {},
          }));
          const item = { ...result, owner: boundRecordModelOwner(entry.owner) };
          prepared.set(item.binding, item);
          return item;
        })(),
      );
      jobs.add(job);
      try {
        return await job;
      } finally {
        jobs.delete(job);
      }
    },
    async ready(selected: readonly { owner: RecordsOwner; binding: RecordModelBinding }[]) {
      check();
      if (sealed) throw recordModelError("model_closed", "Installation is already sealed");
      sealed = true;
      await Promise.all([...jobs]);
      check();
      const selectedNames = new Set<string>();
      const candidates = selected.map((reference) => {
        const item = prepared.get(reference.binding);
        if (!item || ownerKey(item.owner) !== ownerKey(reference.owner)) throw recordModelError("model_closed");
        const entry = entries.find((entry) => ownerKey(entry.owner) === ownerKey(item.owner))!;
        const candidate = entry.controller.installationCandidate(item.owner, item.binding);
        selectedNames.add(bundleKey(item.owner, candidate.bundle));
        return candidate;
      });
      for (const entry of entries)
        for (const bundle of entry.snapshot.bundles) {
          const parameterized = Object.values(bundle.inputs ?? {}).some(
            (input) => input.source === "parameter" && !input.optional,
          );
          if (!parameterized && !selectedNames.has(bundleKey(entry.owner, bundle.id)))
            throw recordModelError("model_not_ready", "A required base model has no prepared binding");
        }
      requireAttempt().ready(candidates);
      readied = true;
    },
    assertCurrent() {
      check();
      requireAttempt().assertCurrent();
    },
    admit() {
      if (!readied) throw recordModelError("model_not_ready");
      return requireAttempt().admit();
    },
    assertAdmitted() {
      requireAttempt().assertAdmitted();
    },
    finishPublished() {
      requireAttempt().finishPublished();
      for (const entry of entries) entry.catalog.publish();
      published = true;
    },
    rollback() {
      if (published) for (const entry of entries) entry.catalog.restore();
      published = false;
      return requireAttempt().rollback();
    },
    close,
  };
};
