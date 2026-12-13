import type { CorePreferenceKey, CorePreferenceRow } from "pstdio-db/sqlite";
import { type JsonObject, ReadModelEngine } from "pstdio-records";
import type { createPersonalIdentity } from "../personal-history/identity";
import { requestHash } from "../records/identity";
import { waitRecordModelTask } from "../records/read-model-wait";
import type { SpaceHandle } from "../records/service";
import type { RecordsOwner } from "../records/types";
import { historyOwnerKey } from "./history/identity";
import type { createPreferenceMutations } from "./preference-mutations";
import type { PreferenceTargets } from "./preferences-store";

export const preferenceSourceError = (code: "model_read_stale" | "model_source_changed" | "model_input_invalid") =>
  Object.assign(new Error(code), { code });
export type PreferenceIdentity = ReturnType<typeof createPersonalIdentity>;

const stableIdentity = async (identity: PreferenceIdentity, signal?: AbortSignal) => {
  for (;;) {
    signal?.throwIfAborted();
    identity.signal.throwIfAborted();
    const revision = identity.revision.id;
    const lifetime = identity.signal;
    const login = await identity.read();
    signal?.throwIfAborted();
    identity.signal.throwIfAborted();
    if (identity.revision.id === revision && !lifetime.aborted) return { login, revision };
  }
};

export const createPreferenceSource = (input: {
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  peek(owner: RecordsOwner): SpaceHandle | undefined;
  mutations: ReturnType<typeof createPreferenceMutations>;
  admit<T>(key: CorePreferenceKey, run: () => Promise<T>): Promise<T>;
  targets(key: CorePreferenceKey): Promise<PreferenceTargets>;
  recover(key: CorePreferenceKey, targets: PreferenceTargets): Promise<void>;
  read(key: CorePreferenceKey, targets: PreferenceTargets): Promise<CorePreferenceRow | null>;
}) => {
  const owner = (key: CorePreferenceKey, namespace?: string): RecordsOwner => ({
    projectId: key.projectId!,
    ownerId: "core",
    ...(namespace && { space: { type: "private", userId: namespace } }),
  });
  const clock = (bound: RecordsOwner) => {
    const handle = input.peek(bound);
    if (!handle) throw preferenceSourceError("model_read_stale");
    return requestHash(ReadModelEngine.sourceClock(handle.store));
  };
  const check = (key: CorePreferenceKey, identity: PreferenceIdentity, revision: JsonObject) => {
    if (
      revision.key !== requestHash(key) ||
      revision.mutation !== input.mutations.revision ||
      revision.identity !== identity.revision.id ||
      identity.signal.aborted ||
      (revision.privateOwner !== null && typeof revision.privateOwner !== "string") ||
      revision.project !== clock(owner(key)) ||
      revision.personal !== (revision.privateOwner === null ? null : clock(owner(key, revision.privateOwner)))
    )
      throw preferenceSourceError("model_read_stale");
  };
  const capture = async (key: CorePreferenceKey, identity: PreferenceIdentity, signal?: AbortSignal) => {
    const principal = await stableIdentity(identity, signal);
    const selected = await input.targets(key);
    const namespace = principal.login
      ? historyOwnerKey({ managerOrigin: principal.login.managerOrigin, accountId: principal.login.accountId })
      : undefined;
    const current = () => {
      signal?.throwIfAborted();
      if (
        identity.signal.aborted ||
        principal.revision !== identity.revision.id ||
        namespace !== selected.privateOwner?.namespace
      )
        throw preferenceSourceError("model_read_stale");
      selected.privateOwner?.signal.throwIfAborted();
    };
    current();
    await input.recover(key, selected);
    current();
    const owners = [owner(key), ...(namespace ? [owner(key, namespace)] : [])];
    const handles = await Promise.all(owners.map((bound) => input.open(bound)));
    const drained = Promise.withResolvers<void>();
    const dispose = () => drained.promise;
    for (const handle of handles) handle.disposers.add(dispose);
    try {
      await Promise.all(handles.map((handle) => handle.store.durable()));
      current();
      const revision = {
        key: requestHash(key),
        mutation: input.mutations.revision,
        identity: principal.revision,
        privateOwner: namespace ?? null,
        project: clock(owners[0]!),
        personal: namespace ? clock(owners[1]!) : null,
      } satisfies JsonObject;
      const row = await input.read(key, selected);
      current();
      check(key, identity, revision);
      return { row: structuredClone(row), revision };
    } finally {
      drained.resolve();
      for (const handle of handles) handle.disposers.delete(dispose);
    }
  };
  return {
    readSource(key: CorePreferenceKey, identity: PreferenceIdentity, options: { signal?: AbortSignal } = {}) {
      if (key.scope !== "project" || !key.projectId || key.projectId !== key.scopeId || !key.key.startsWith("setting:"))
        return Promise.reject(preferenceSourceError("model_source_changed"));
      const job = input.admit(key, () => capture(key, identity, options.signal));
      return options.signal ? waitRecordModelTask(job, options.signal) : job;
    },
    checkSource: check,
  };
};
