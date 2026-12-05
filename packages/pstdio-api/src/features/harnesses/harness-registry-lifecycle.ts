import type { HarnessHandle, HarnessRegistry } from "pstdio-api-runtime-host";
import type { RuntimeHarnessRecord } from "pstdio-extensions";
import {
  type ProcessEnvironmentSource,
  processEnvironmentSourceIdentity,
} from "../extensions/process-environment/permissions";

type Entry = { record: RuntimeHarnessRecord; handle: HarnessHandle; sourceIdentity?: string };
type SourceForRecord = (record: RuntimeHarnessRecord) => ProcessEnvironmentSource | undefined;

const identityOf = (source?: ProcessEnvironmentSource) => source && processEnvironmentSourceIdentity(source);
// `cleanup` is only an ordering barrier and never rejects: a failed disposal is
// reported once to whoever retired the worker, not replayed to every later caller.
type Scope = { entries: Map<string, Entry>; cleanup: Promise<void> };

const sameProvider = (left: RuntimeHarnessRecord, right: RuntimeHarnessRecord) => {
  if (left.sourcePath !== right.sourcePath || left.name !== right.name) return false;
  const { params: leftParams, ...leftDefinition } = left.provider;
  const { params: rightParams, ...rightDefinition } = right.provider;
  const keys = Object.keys(leftDefinition) as Array<keyof typeof leftDefinition>;
  return (
    keys.length === Object.keys(rightDefinition).length &&
    keys.every((key) => leftDefinition[key] === rightDefinition[key]) &&
    JSON.stringify(leftParams) === JSON.stringify(rightParams)
  );
};

// Handles, rather than catalog snapshots, own workers. Rebuilding view metadata
// must not close a healthy worker from an unchanged provider module.
export const createHarnessRegistryLifecycle = (
  build: (records: RuntimeHarnessRecord[], sourceForRecord?: SourceForRecord) => HarnessRegistry,
  /** Receives cleanup failures of workers retired while resolving harnesses, which have no caller to reject. */
  onCleanupError: (error: unknown) => void = () => {},
) => {
  const scopes = new Map<string | undefined, Scope>();
  let closed = false;
  let closing: Promise<void> | undefined;
  const ensureActive = () => {
    if (closed) throw new Error("Harness registry has been disposed.");
  };
  const scopeFor = (projectId?: string) => {
    let scope = scopes.get(projectId);
    if (!scope) {
      scope = { entries: new Map(), cleanup: Promise.resolve() };
      scopes.set(projectId, scope);
    }
    return scope;
  };

  // Resolves once these workers and every earlier retirement in the scope settled;
  // rejects only with failures of these workers.
  const retire = (scope: Scope, entries: Entry[]): Promise<void> => {
    if (!entries.length) return scope.cleanup;
    for (const entry of entries) scope.entries.delete(entry.record.id);
    // dispose marks each old handle closed synchronously. The barrier also waits
    // for earlier cleanup, so replacement workers cannot overlap retired ones.
    const disposals = entries.map(({ handle }) => handle.dispose());
    const settled = Promise.all([scope.cleanup, Promise.allSettled(disposals)]).then(([, results]) =>
      results.flatMap((result) => (result.status === "rejected" ? [result.reason] : [])),
    );
    scope.cleanup = settled.then(() => undefined);
    const outcome = settled.then((errors) => {
      if (errors.length) throw new AggregateError(errors, "Harness worker cleanup failed.");
    });
    outcome.catch(() => {});
    return outcome;
  };

  return {
    remove: async (projectId: string) => {
      const scope = scopes.get(projectId);
      if (!scope) return;
      await retire(scope, [...scope.entries.values()]);
      scopes.delete(projectId);
    },
    get: async (records: RuntimeHarnessRecord[], projectId?: string, sourceForRecord?: SourceForRecord) => {
      ensureActive();
      const scope = scopeFor(projectId);
      // Namespaced ids are unique: the last install of a colliding id wins, and the
      // collision is reported so the host can surface it.
      const selected = new Map<string, RuntimeHarnessRecord>();
      const duplicates: string[] = [];
      for (const record of records) {
        if (selected.has(record.id)) duplicates.push(record.id);
        selected.set(record.id, record);
      }
      retire(
        scope,
        [...scope.entries.values()].filter(({ record, sourceIdentity }) => {
          const next = selected.get(record.id);
          return !next || sourceIdentity !== identityOf(sourceForRecord?.(next)) || !sameProvider(record, next);
        }),
      ).catch(onCleanupError);
      for (;;) {
        const cleanup = scope.cleanup;
        await cleanup;
        if (cleanup === scope.cleanup) break;
      }
      ensureActive();
      const missing = [...selected.values()].filter((record) => !scope.entries.has(record.id));
      const added = build(missing, sourceForRecord);
      for (const record of missing) {
        const handle = added.get(record.id);
        if (handle)
          scope.entries.set(record.id, { record, handle, sourceIdentity: identityOf(sourceForRecord?.(record)) });
      }
      const handles = [...selected.keys()].flatMap((id) => {
        const entry = scope.entries.get(id);
        return entry ? [entry.handle] : [];
      });
      return {
        get: (id: string) => handles.find((handle) => handle.id === id) ?? null,
        list: () => handles,
        duplicates,
        dispose: () => retire(scope, [...scope.entries.values()]),
      };
    },
    dispose: () => {
      closed = true;
      closing ??= (async () => {
        const results = await Promise.allSettled(
          [...scopes.values()].map((scope) => retire(scope, [...scope.entries.values()])),
        );
        const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
        if (errors.length) throw new AggregateError(errors, "Harness registry cleanup failed.");
      })();
      return closing;
    },
  };
};
