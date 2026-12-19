import { isMainThread } from "node:worker_threads";
import { finishRuntimeOperation, startRuntimeOperation } from "pstdio-diagnostics";
import { readPreparationBackendDefinition } from "../preparation-command";
import { readAcceptedRevision } from "../prepared-revision";
import { createBackendWorkerEnvironment } from "../process-environment";
import {
  type DefinitionRevision,
  definitionDigest,
  forgetCachedDefinition,
  readCachedDefinition,
  writeCachedDefinition,
} from "./definition-cache";
import { backendWorkerCommand, createBackendWorkerPool } from "./pool";
import { BackendUnavailableError, ExtensionDefinitionMismatchError, recordBackendStop } from "./protocol";
import { type BackendWorker, startBackendWorker } from "./supervisor";

type Revision = DefinitionRevision & { manifest: { id: string } };
type Generation = {
  key: string;
  digest: string;
  order: number;
  worker: { key: string; retirement?: Promise<void> };
};
type Source = {
  active?: Generation;
  candidate?: Generation;
  updating?: Promise<void>;
  retained: Map<Generation, number>;
};

const keyOf = (revision: DefinitionRevision) => `${revision.entryPath}#${revision.id}`;
const entryOf = (key: string) => key.slice(0, key.lastIndexOf("#"));
const pool = createBackendWorkerPool((key) => ({ env: createBackendWorkerEnvironment(), entryPath: entryOf(key) }));
const sources = new Map<string, Source>();
let updates = Promise.resolve();
let closing: Promise<void> | undefined;
let epoch = 0;
let generationOrder = 0;

// Loads of the same revision that miss the cache together share one reading worker.
const reading = new Map<string, Promise<unknown>>();
const digests = new WeakMap<BackendWorker, string>();
let definitionReads = 0;

/** How many times a worker evaluated an entry only to report its definition. */
export const readBackendDefinitionReadCount = () => definitionReads;

const shutDown = () => new BackendUnavailableError("Extension backends were shut down.");
const retired = ({ worker }: Generation) => {
  const error = new BackendUnavailableError("This extension backend generation was retired.");
  const { retirement } = worker;
  return retirement ? recordBackendStop(error, () => retirement) : error;
};

const assertOpen = (loadedIn: number) => {
  if (loadedIn !== epoch || closing) throw shutDown();
};

const updateSource = (source: Source, work: () => Promise<void>) => {
  const update = updates.then(work).finally(() => {
    if (source.updating === update) source.updating = undefined;
  });
  source.updating = update;
  updates = update.catch(() => {});
  return update;
};

const sameDefinition = (a: Generation | undefined, b: Pick<Generation, "key" | "digest">) =>
  a?.key === b.key && a.digest === b.digest;

const workerIsShared = (source: Source, workerKey: string) =>
  [...sources.values()].some(
    (other) => other !== source && (other.active?.worker.key === workerKey || retainsWorker(other, workerKey)),
  );

const retainsWorker = (source: Source, key: string) => {
  for (const generation of source.retained.keys()) if (generation.worker.key === key) return true;
  return false;
};

// A published project can still be serving this definition while another project
// using the same installed folder has switched to a newer worker.
const retainGeneration = (source: Source, generation: Generation, loadedIn: number) => {
  source.retained.set(generation, (source.retained.get(generation) ?? 0) + 1);
  return () => {
    const remaining = source.retained.get(generation)! - 1;
    if (remaining) {
      source.retained.set(generation, remaining);
      return;
    }
    source.retained.delete(generation);
    if (loadedIn !== epoch || source.active === generation) return;
    // Serialize the last release with adoptions and reloads. The pool preserves
    // failed stop results for cleanup and shutdown.
    void updateSource(source, async () => {
      const { worker } = generation;
      if (
        loadedIn !== epoch ||
        worker.retirement ||
        source.active?.worker.key === worker.key ||
        retainsWorker(source, worker.key) ||
        workerIsShared(source, worker.key)
      )
        return;
      worker.retirement = pool.retire(worker.key);
      await worker.retirement;
    });
  };
};

const workerFor = (key: string) => {
  // Folders sharing a worker also share its stop result, including after one folder upgrades first.
  const shared = [...sources.values()]
    .flatMap((known) => [known.active, known.candidate, ...known.retained.keys()])
    .find((known) => known?.worker.key === key && !known.worker.retirement);
  return shared?.worker ?? { key };
};

const retainedOlderGeneration = (source: Source, generation: Generation) =>
  source.active &&
  source.active.order > generation.order &&
  source.active.key !== generation.key &&
  source.retained.has(generation);

// A cached definition can be published again without invoking it. Join the
// previous stop before binding that definition to a live worker.
const restoreWorker = async (generation: Generation, loadedIn: number) => {
  await generation.worker.retirement;
  assertOpen(loadedIn);
  generation.worker = workerFor(generation.worker.key);
};

const adoptGeneration = async (
  source: Source,
  generation: Generation,
  loadedIn: number,
  isRestored: () => Promise<boolean>,
) => {
  if (!source.updating && sameDefinition(source.active, generation)) return;
  await updateSource(source, async () => {
    assertOpen(loadedIn);
    const previous = source.active;
    if (sameDefinition(previous, generation)) return;
    const older = previous && previous.order > generation.order;
    if (older && previous.key === generation.key) throw retired(generation);
    const fallback = older && !(await isRestored());
    assertOpen(loadedIn);
    if (fallback && !retainedOlderGeneration(source, generation)) throw retired(generation);
    if (generation.worker.retirement) await restoreWorker(generation, loadedIn);
    // A fallback keeps its own worker. Only a rollback moves the source back.
    if (fallback) return;
    if (older) generation.order = ++generationOrder;
    if (
      previous &&
      previous.worker.key !== generation.worker.key &&
      !retainsWorker(source, previous.worker.key) &&
      !workerIsShared(source, previous.worker.key)
    ) {
      previous.worker.retirement = pool.retire(previous.worker.key);
      await previous.worker.retirement;
      assertOpen(loadedIn);
    }
    source.active = generation;
  });
};

/** Evaluates the entry in a short-lived worker that stops as soon as it has reported its definition. */
const readDefinition = async (revision: Revision) => {
  const started = startRuntimeOperation("extension.backend.definition", { extensionId: revision.manifest.id });
  definitionReads += 1;
  let failed = true;
  try {
    const options = {
      command: backendWorkerCommand(),
      env: createBackendWorkerEnvironment(),
      entryPath: revision.entryPath,
    };
    let definition: unknown;
    if (!isMainThread) definition = await readPreparationBackendDefinition(options);
    else {
      const worker = await startBackendWorker(options);
      await worker.stop();
      definition = worker.definition;
    }
    writeCachedDefinition(revision, definition);
    failed = false;
    return definition;
  } finally {
    finishRuntimeOperation(started, { failed });
  }
};

const cachedOrRead = (revision: Revision) => {
  const cached = readCachedDefinition(revision);
  if (cached) return Promise.resolve(cached.definition);
  const pending = reading.get(revision.id);
  if (pending) return pending;
  const read = readDefinition(revision).finally(() => reading.delete(revision.id));
  reading.set(revision.id, read);
  return read;
};

const acquireMatching = async (source: Source, generation: Generation, revision: Revision, loadedIn: number) => {
  const {
    digest,
    worker: { key: workerKey },
  } = generation;
  const assertActive = () => {
    assertOpen(loadedIn);
    if (
      !generation.worker.retirement &&
      retainedOlderGeneration(source, generation) &&
      generation.worker.key === workerKey
    )
      return;
    if (
      generation.worker.retirement ||
      !sameDefinition(source.active, generation) ||
      source.active?.worker.key !== workerKey
    )
      throw retired(generation);
  };
  assertActive();
  const worker = await pool.acquire(workerKey);
  assertActive();
  let reported = digests.get(worker);
  if (reported === undefined) {
    reported = definitionDigest(worker.definition);
    digests.set(worker, reported);
  }
  if (reported === digest) return worker;
  // The entry reports a different definition each time it loads. The next load reads it again.
  forgetCachedDefinition(revision.id);
  await pool.retire(workerKey);
  throw new ExtensionDefinitionMismatchError(revision.manifest.id);
};

/**
 * Returns the definition a source generation reports and a way to reach its worker. The
 * definition comes from the revision's cache when it can be trusted, so no worker starts until
 * a handler runs. Every call asks the pool again, so a worker that crashed is replaced by the next
 * call, never by a restart loop.
 */
export const loadBackendDefinition = async (packagePath: string, revision: Revision, definitionOnly = false) => {
  // Source checks run in preparation threads. They only need the reported data.
  if (definitionOnly || !isMainThread)
    return {
      definition: await cachedOrRead(revision),
      acquire: () => Promise.reject(new BackendUnavailableError("Backend handlers are unavailable during inspection.")),
    };
  const loadedIn = epoch;
  assertOpen(loadedIn);
  const key = keyOf(revision);
  const order = ++generationOrder;
  const source: Source = sources.get(packagePath) ?? { retained: new Map() };
  sources.set(packagePath, source);
  const definition = await cachedOrRead(revision);
  assertOpen(loadedIn);
  const digest = definitionDigest(definition);
  const existing = [source.active, source.candidate, ...source.retained.keys()].find((known) =>
    sameDefinition(known, { key, digest }),
  );
  const generation = existing ?? { key, digest, order, worker: workerFor(key) };
  if (!source.candidate || source.candidate.order < generation.order) source.candidate = generation;
  const acquire = async () => {
    await adoptGeneration(source, generation, loadedIn, async () => {
      return (await readAcceptedRevision(packagePath, revision.extensionApiMode))?.id === revision.id;
    });
    return acquireMatching(source, generation, revision, loadedIn);
  };
  return { definition, acquire, retain: () => retainGeneration(source, generation, loadedIn) };
};

/** Start the committed backend without switching the previous worker away from its calls. */
export const primeAcceptedExtensionBackend = async (packagePath: string, revision: Revision) => {
  if (!isMainThread || closing) return;
  const loadedIn = epoch;
  if ((await readAcceptedRevision(packagePath, revision.extensionApiMode))?.id !== revision.id) return;
  assertOpen(loadedIn);
  await pool.acquire(keyOf(revision));
};

/** Give a reloaded folder fresh worker state for its unchanged active generation. */
export const restartBackendWorker = async (packagePath: string, revision: DefinitionRevision) => {
  const source = sources.get(packagePath);
  if (!source) return;
  await updateSource(source, async () => {
    const active = source.active;
    if (!active || active.key !== keyOf(revision)) return;
    if (workerIsShared(source, active.worker.key)) {
      // Other folders still need the shared worker. Start a separate one for this folder on demand.
      active.worker = { key: `${active.key}.${++generationOrder}` };
      return;
    }
    await pool.retire(active.worker.key);
  });
};

export const closeBackendWorkers = () => {
  if (closing) return closing;
  epoch += 1;
  sources.clear();
  closing = updates
    .then(async () => {
      const [stopped] = await Promise.allSettled([pool.close(), ...reading.values()]);
      if (stopped.status === "rejected") throw stopped.reason;
    })
    .finally(() => {
      closing = undefined;
    });
  return closing;
};
