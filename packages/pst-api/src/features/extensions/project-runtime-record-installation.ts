import { isDeepStrictEqual } from "node:util";
import type { ProjectExtensionRuntimeSnapshot } from "./project-extension-runtime-snapshot";
import { reportRuntimeCleanupFailure } from "./project-runtime-publication";
import type {
  createRuntimeRecordSources,
  RuntimeRecordService,
  RuntimeRecordSource,
} from "./project-runtime-record-source";
import type { RuntimeRecordStorage } from "./project-runtime-record-storage";
import type { ProjectState } from "./project-runtime-state";

export interface RuntimePublication {
  snapshot: ProjectExtensionRuntimeSnapshot;
  commit(): void;
  restore(): void;
  notify(): void;
}

const prepareBaseModels = async (
  installation: Awaited<ReturnType<RuntimeRecordService["beginReadModelInstallation"]>>,
  candidate: Awaited<ReturnType<ReturnType<typeof createRuntimeRecordSources>["candidate"]>>,
  source: RuntimeRecordSource["snapshot"],
) => {
  const selected = [];
  for (const { owner } of candidate.scopes) {
    const declaration = source.recordStorage?.find(({ extensionId }) => extensionId === owner.ownerId);
    for (const bundle of declaration?.bundles ?? []) {
      const parameterized = Object.values(bundle.inputs ?? {}).some(
        (input) => input.source === "parameter" && !input.optional,
      );
      if (!parameterized) selected.push(await installation.prepare(owner, { bundle: bundle.id }));
    }
  }
  await installation.ready(selected);
};

const reconcilePublishedModels = async (
  records: RuntimeRecordService,
  candidate: Awaited<ReturnType<ReturnType<typeof createRuntimeRecordSources>["candidate"]>>,
  failures: unknown[],
  signal: AbortSignal,
) => {
  for (const scope of candidate.scopes) {
    try {
      await records.reconcileReadModels(scope.owner, scope.capture, { signal });
    } catch (cleanup) {
      failures.push(cleanup);
    }
  }
};

// A backend reload changes the source fingerprint even when its Records schema is identical.
// Only compare storage and ownership here. Read models still require their full source proof.
const storageDefinition = ({
  sourceRevision: _revision,
  fingerprint: _fingerprint,
  ...definition
}: RuntimeRecordStorage) => definition;

/** The catalog retains its execution gate and source authority across the actual Store durability barrier. */
export const installRecordRuntimeCandidate = async (input: {
  state: ProjectState;
  records: RuntimeRecordService;
  sources: ReturnType<typeof createRuntimeRecordSources>;
  source: RuntimeRecordSource["snapshot"];
  validate(): void;
  preparePublication(): RuntimePublication;
}) => {
  const { state, records, sources } = input;
  input.validate();
  // An installer can wait for provisioning while holding the current command.
  // Adding a separate owner cannot replace its indexes. Existing models still
  // need the drain because their admission proof includes the catalog revision.
  const requiresDrain =
    state.indexesUntrusted ||
    !sources.previousCompatible(state) ||
    state.current?.recordStorage?.some((previous) => {
      if (previous.bundles.length) return true;
      const next = input.source.recordStorage?.find((entry) => entry.extensionId === previous.extensionId);
      return !next || !isDeepStrictEqual(storageDefinition(previous), storageDefinition(next));
    });
  const resume = requiresDrain ? await state.executions.pauseInstallation() : undefined;
  const previousTrust = state.indexesUntrusted;
  state.indexesUntrusted = true;
  let candidate: Awaited<ReturnType<typeof sources.candidate>> | undefined;
  let installation: Awaited<ReturnType<RuntimeRecordService["beginReadModelInstallation"]>> | undefined;
  let publication: RuntimePublication | undefined;
  let published = false;
  const failures: unknown[] = [];
  try {
    candidate = await sources.candidate(state, input.source, input.validate);
    candidate.assert();
    if (candidate.scopes.length) {
      installation = await records.beginReadModelInstallation(candidate.scopes, { signal: state.lifetime.signal });
      await prepareBaseModels(installation, candidate, input.source);
      candidate.assert();
      installation.assertCurrent();
      candidate.adopt();
      await installation.admit().durable;
      candidate.assert();
      installation.assertAdmitted();
    } else candidate.adopt();
    publication = input.preparePublication();
    candidate.assert();
    // Both calls are synchronous. Nothing can run between pin release and these precomputed plain assignments.
    installation?.finishPublished();
    publication.commit();
    candidate.publish(publication.snapshot);
    published = true;
  } catch (error) {
    failures.push(error);
    candidate?.restore();
    publication?.restore();
    try {
      if (installation) await installation.rollback().durable;
      state.indexesUntrusted = previousTrust || !sources.previousCompatible(state);
    } catch (rollback) {
      failures.push(rollback);
      state.indexesUntrusted = true;
    }
  } finally {
    try {
      await installation?.close();
    } catch (cleanup) {
      failures.push(cleanup);
      if (!published) state.indexesUntrusted = true;
    }
    candidate?.cancel();
    resume?.();
  }
  if (published) {
    publication!.notify();
    if (candidate!.changed) sources.changed({ projectId: input.source.project.id, reason: "runtime_refresh" });
    await reconcilePublishedModels(records, candidate!, failures, state.lifetime.signal);
    if (failures.length) reportRuntimeCleanupFailure(input.source.project.id, failures);
    return publication!.snapshot;
  }
  if (failures.length === 1) throw failures[0];
  throw new AggregateError(failures, "Runtime model installation failed");
};
