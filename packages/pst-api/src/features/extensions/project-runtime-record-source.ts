import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { requestHash } from "../../services/records/identity";
import { recordModelError } from "../../services/records/read-model-inputs";
import type { RecordModelDeclarationPort } from "../../services/records/read-model-types";
import type { RecordsOwner, RecordsService } from "../../services/records/types";
import type { ProjectExtensionRuntimeSnapshot, RuntimeInvalidationInput } from "./project-extension-runtime-snapshot";
import type { ProjectState } from "./project-runtime-state";

export type RuntimeRecordService = Pick<
  RecordsService,
  "registerKinds" | "kindSignature" | "beginReadModelInstallation" | "reconcileReadModels"
>;
export interface RuntimeRecordOwner {
  projectId: string;
  extensionId: string;
  installedExtensionId: string;
  extensionInstanceId: string;
}
export interface RuntimeRecordSource {
  id: string;
  snapshot: Pick<ProjectExtensionRuntimeSnapshot, "project" | "enabledSources" | "recordStorage">;
  published?: ProjectExtensionRuntimeSnapshot;
  kinds: Readonly<Record<string, string>>;
}
export interface RuntimeRecordAdmission {
  current?: RuntimeRecordSource;
  adopted?: RuntimeRecordSource;
  pending?: RuntimeRecordSource;
}

const unavailable = () => {
  throw recordModelError("model_source_changed", "Record runtime declarations are unavailable");
};
export const unavailableRuntimeRecordDeclarations: RecordModelDeclarationPort = {
  capture: unavailable,
  check: unavailable,
  checkAdmitted: unavailable,
  watch: unavailable,
};

/** These are pointers in the actual catalog, never a token-to-snapshot registry. */
export const createRuntimeRecordSources = (input: {
  records: RuntimeRecordService;
  resolveOwner(projectId: string, extensionId: string): RuntimeRecordOwner | null;
  state(projectId: string): ProjectState | undefined;
  ready(projectId: string): Promise<ProjectExtensionRuntimeSnapshot>;
}) => {
  const identity = crypto.randomUUID();
  const listeners = new Set<{ projectId: string; changed(): void }>();
  const fail = (): never => {
    throw recordModelError("model_source_changed", "The runtime declaration source is unavailable");
  };
  const assertProject = (owner: RecordsOwner) => {
    if (owner.space && owner.space.type !== "project") fail();
    const state = input.state(owner.projectId);
    if (!state || state.lifetime.signal.aborted) return fail();
    return state;
  };
  const metadata = (source: RuntimeRecordSource, owner: RecordsOwner) => {
    const snapshot = source.snapshot;
    if (snapshot.project.id !== owner.projectId) fail();
    const declaration = snapshot.recordStorage?.find(({ extensionId }) => extensionId === owner.ownerId);
    const current = input.resolveOwner(owner.projectId, owner.ownerId);
    if (declaration) {
      if (
        !current ||
        current.projectId !== owner.projectId ||
        current.extensionId !== owner.ownerId ||
        current.extensionInstanceId !== declaration.extensionInstanceId ||
        current.installedExtensionId !== declaration.installedExtensionId
      )
        fail();
    } else if (
      current ||
      snapshot.enabledSources.some(({ installedSource }) => installedSource.extension_id === owner.ownerId)
    )
      fail();
    const kinds = input.records.kindSignature(owner, declaration?.kinds ?? {});
    if (!kinds || source.kinds[owner.ownerId] !== kinds) return fail();
    return { declaration, kinds };
  };
  const revision = (source: RuntimeRecordSource, owner: RecordsOwner) => {
    const { declaration, kinds } = metadata(source, owner);
    return {
      catalog: identity,
      projectId: owner.projectId,
      ownerId: owner.ownerId,
      source: source.id,
      declaration: declaration?.fingerprint ?? "removed",
      kinds,
    };
  };
  const capture = (source: RuntimeRecordSource, owner: RecordsOwner) => {
    const proof = revision(source, owner);
    const { declaration } = metadata(source, owner);
    return {
      bundles: declaration?.bundles ?? [],
      revision: proof,
      ...(declaration ? { settingsContext: declaration.settingsContext } : {}),
      async close() {},
    };
  };
  const check = (owner: RecordsOwner, proof: JsonObject, admitted: boolean) => {
    const state = assertProject(owner);
    const sources = admitted
      ? [state.recordModels.adopted]
      : [state.recordModels.current, state.recordModels.pending, state.recordModels.adopted];
    const source = sources.find((candidate) => candidate && candidate.id === proof.source);
    if (!source || requestHash(revision(source, owner)) !== requestHash(proof)) fail();
  };
  const declarations: RecordModelDeclarationPort = {
    async capture(owner, signal) {
      signal?.throwIfAborted();
      const state = assertProject(owner);
      await input.ready(owner.projectId);
      signal?.throwIfAborted();
      if (state.indexesUntrusted || assertProject(owner) !== state) return fail();
      const source = state.recordModels.current;
      if (!source || state.current !== source.published) return fail();
      return capture(source, owner);
    },
    check: (owner, proof) => check(owner, proof, false),
    checkAdmitted: (owner, proof) => check(owner, proof, true),
    watch(owner, changed) {
      assertProject(owner);
      const listener = { projectId: owner.projectId, changed };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    declarations,
    async candidate(state: ProjectState, snapshot: RuntimeRecordSource["snapshot"], validate: () => void) {
      const previous = state.recordModels.current;
      const owners = new Set([
        ...Object.keys(previous?.kinds ?? {}),
        ...(snapshot.recordStorage?.map(({ extensionId }) => extensionId) ?? []),
      ]);
      const kinds: Record<string, string> = {};
      for (const ownerId of owners) {
        validate();
        const owner = { projectId: snapshot.project.id, ownerId };
        const declaration = snapshot.recordStorage?.find(({ extensionId }) => extensionId === ownerId);
        if (!declaration && input.resolveOwner(owner.projectId, ownerId)) fail();
        // Canonical schema admission is a prerequisite, outside every cache transaction.
        await input.records.registerKinds({ ...owner, kinds: declaration?.kinds ?? {} });
        validate();
        kinds[ownerId] = input.records.kindSignature(owner, declaration?.kinds ?? {}) ?? fail();
      }
      const declarationKey = (data: RuntimeRecordSource["snapshot"], signatures: Readonly<Record<string, string>>) =>
        requestHash({
          declarations: data.recordStorage?.map(({ extensionId, fingerprint }) => [extensionId, fingerprint]) ?? [],
          kinds: signatures,
        });
      const unchanged =
        previous &&
        state.loadedContributionRevision === state.contributionRevision &&
        declarationKey(previous.snapshot, previous.kinds) === declarationKey(snapshot, kinds);
      const source: RuntimeRecordSource = {
        id: unchanged ? previous.id : crypto.randomUUID(),
        snapshot,
        kinds: Object.freeze(kinds),
      };
      state.recordModels.pending = source;
      const scopes = [...owners].map((ownerId) => {
        const owner = { projectId: snapshot.project.id, ownerId, signal: state.lifetime.signal };
        return { owner, capture: async () => capture(source, owner) };
      });
      const assert = () => {
        validate();
        state.lifetime.signal.throwIfAborted();
        if (state.recordModels.pending !== source) fail();
        for (const { owner } of scopes) revision(source, owner);
      };
      return {
        scopes,
        snapshot,
        changed: !unchanged,
        assert,
        adopt() {
          assert();
          state.recordModels.adopted = source;
        },
        publish(published: ProjectExtensionRuntimeSnapshot) {
          source.published = published;
          state.recordModels.current = source;
          state.recordModels.pending = undefined;
        },
        restore() {
          state.recordModels.current = previous;
          state.recordModels.adopted = previous;
        },
        cancel() {
          if (state.recordModels.pending === source) state.recordModels.pending = undefined;
        },
      };
    },
    previousCompatible(state: ProjectState) {
      const previous = state.recordModels.current;
      if (!previous) return true;
      try {
        for (const ownerId of Object.keys(previous.kinds))
          revision(previous, { projectId: previous.snapshot.project.id, ownerId });
        return true;
      } catch {
        return false;
      }
    },
    changed(event: RuntimeInvalidationInput) {
      for (const listener of listeners) {
        if (event.projectId && event.projectId !== listener.projectId) continue;
        try {
          listener.changed();
        } catch {
          // A subscriber cannot alter runtime ownership or prevent the other subscriptions from waking.
        }
      }
    },
    close() {
      listeners.clear();
    },
  };
};
