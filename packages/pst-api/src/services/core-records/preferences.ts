import { AsyncLocalStorage } from "node:async_hooks";
import type { CorePreferenceKey, CorePreferenceSync, CorePreferences } from "pstdio-db/sqlite";
import { assertOwner, requestHash } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "../records/types";
import { createPreferenceMutations } from "./preference-mutations";
import { createProjectPreferenceQuery } from "./preference-project-query";
import { createPreferenceSource, preferenceSourceError } from "./preference-source";
import { mergePreferencePages, preferenceAfter, preferenceNamespace, preferenceProject } from "./preferences-layout";
import {
  createPreferenceStore,
  type PreferenceTargets,
  type PrivateRecordOwner,
  type PrivateRecordSpace,
  privateRecordSpace,
} from "./preferences-store";

const modes = ["device", "personal", "team"] as const;
interface Intent {
  key: CorePreferenceKey;
  target: CorePreferenceSync | null;
  fingerprint?: string;
  privateNamespace?: string;
  operation: string;
}
const intentsKey = "core.preference-transitions";
export const createCorePreferences = (
  input: Pick<AppRecordsInput, "local"> & {
    records: RecordsService;
    open: (owner: RecordsOwner) => Promise<SpaceHandle>;
    peek: (owner: RecordsOwner) => SpaceHandle | undefined;
    privateOwner?: () => Promise<PrivateRecordOwner | undefined>;
    serial: <T>(key: string, run: () => Promise<T>) => Promise<T>;
    measure: (
      extensionId: string,
      privateOwner?: PrivateRecordSpace,
      keyPrefix?: string,
    ) => Promise<{ bytes: number; entries: number }>;
  },
) => {
  const active = new AsyncLocalStorage<{ extensionId: string; active: boolean }>();
  const mutations = createPreferenceMutations((run) => active.exit(run));
  const store = createPreferenceStore({ ...input, deviceChanged: mutations.progress });
  const withOwnerAdmission = <T>(extensionId: string, run: () => Promise<T>) => {
    assertOwner(extensionId);
    const current = active.getStore();
    if (current?.active) {
      if (current.extensionId === extensionId) return run();
      throw new Error("Cannot nest preference admissions for different owners");
    }
    return input.serial(`preferences:${extensionId}`, () => {
      const admission = { extensionId, active: true };
      return active.run(admission, async () => {
        try {
          return await run();
        } finally {
          admission.active = false;
        }
      });
    });
  };
  const privateSpace = async () => {
    const lease = await input.privateOwner?.();
    lease?.signal.throwIfAborted();
    return lease ? privateRecordSpace(lease) : undefined;
  };
  const targets = async (key: Omit<CorePreferenceKey, "key">) => {
    const projectId = preferenceProject(key);
    const selected: PreferenceTargets = { projectId, privateOwner: projectId ? await privateSpace() : undefined };
    return selected;
  };
  const intents = () => (input.local.meta.get(intentsKey) ?? {}) as Record<string, Intent>;
  const saveIntent = (id: string, intent?: Intent) => {
    const all = intents();
    if (intent) all[id] = intent;
    else delete all[id];
    input.local.meta.set(intentsKey, all);
  };
  const cleanup = async (id: string, intent: Intent, selected: PreferenceTargets) => {
    if (intent.privateNamespace && selected.privateOwner?.namespace !== intent.privateNamespace) return;
    // A failed read-triggered recovery invalidates old witnesses without scheduling its own retry.
    mutations.invalidate();
    selected.privateOwner?.signal.throwIfAborted();
    if (intent.target) {
      const current = await store.read(intent.target, intent.key, selected);
      // The target was never durably written: leave the old value intact.
      if (!current || requestHash(current.value) !== intent.fingerprint) {
        saveIntent(id);
        mutations.progress();
        return;
      }
    }
    for (const mode of modes)
      if (mode !== intent.target) await store.clear(intent.key, mode, selected, `${intent.operation}:clear:${mode}`);
    saveIntent(id);
    mutations.progress();
  };
  const recover = async (key: Omit<CorePreferenceKey, "key">, selected: PreferenceTargets) => {
    const namespace = preferenceNamespace(key);
    for (const [id, intent] of Object.entries(intents()))
      if (preferenceNamespace(intent.key) === namespace && preferenceProject(intent.key) === selected.projectId)
        await cleanup(id, intent, selected);
  };
  const read = async (key: CorePreferenceKey, selected: PreferenceTargets) => {
    for (const mode of modes) {
      const row = await store.read(mode, key, selected);
      if (row) return row;
    }
    return null;
  };
  const preferences = {
    get: (key) =>
      withOwnerAdmission(key.extensionId, async () => {
        const selected = await targets(key);
        await recover(key, selected);
        const row = await read(key, selected);
        selected.privateOwner?.signal.throwIfAborted();
        return row;
      }),
    set: (value) =>
      withOwnerAdmission(value.extensionId, async () => {
        mutations.changed();
        const selected = await targets(value);
        await recover(value, selected);
        // Account-wide preferences need a separate storage surface. This release keeps them local.
        const sync = value.sync === "personal" && !selected.projectId ? "device" : value.sync;
        if (sync === "personal" && !selected.privateOwner) throw new Error("private_owner_unavailable");
        if (sync !== "device" && !selected.projectId)
          throw new Error("Record-backed preferences require project context");
        const { value: json, sync: _requestedSync, ...key } = value;
        const operation = `preference:${crypto.randomUUID()}`;
        const id = requestHash([selected.projectId ?? null, preferenceNamespace(key), key.key]);
        const intent: Intent = {
          key,
          target: sync,
          fingerprint: requestHash(json),
          operation,
          ...(selected.privateOwner && { privateNamespace: selected.privateOwner.namespace }),
        };
        saveIntent(id, intent);
        const row = await store.write(key, json, sync, selected, operation);
        await cleanup(id, intent, selected);
        return row;
      }),
    remove: (key) =>
      withOwnerAdmission(key.extensionId, async () => {
        mutations.changed();
        const selected = await targets(key);
        await recover(key, selected);
        const previous = await read(key, selected);
        const id = requestHash([selected.projectId ?? null, preferenceNamespace(key), key.key]);
        const intent: Intent = {
          key,
          target: null,
          operation: `preference:${crypto.randomUUID()}`,
          ...(selected.privateOwner && { privateNamespace: selected.privateOwner.namespace }),
        };
        saveIntent(id, intent);
        await cleanup(id, intent, selected);
        return previous;
      }),
    query: (query: Parameters<CorePreferences["query"]>[0] & { keyPrefix?: string }) =>
      withOwnerAdmission(query.extensionId, async () => {
        if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200)
          throw new Error("Preferences limit must be1..200");
        const selected = await targets(query);
        await recover(query, selected);
        const scope = requestHash([
          selected.projectId ?? null,
          preferenceNamespace(query),
          query.sync ?? null,
          selected.privateOwner?.namespace ?? null,
          query.keyPrefix ?? null,
        ]);
        const after = preferenceAfter(scope, query.after);
        const pages = await Promise.all(
          (query.sync ? [query.sync] : modes).map((mode) =>
            store.page(query, mode, selected, Math.min(200, query.limit + 1), after),
          ),
        );
        selected.privateOwner?.signal.throwIfAborted();
        return mergePreferencePages(pages, query.limit, scope);
      }),
  } satisfies CorePreferences;
  return {
    ...preferences,
    withOwnerAdmission,
    watchSource: mutations.watch,
    wakeSource: mutations.wake,
    ...createPreferenceSource({
      ...input,
      mutations,
      targets,
      recover,
      read,
      admit: (key, run) => {
        if (active.getStore()?.active) return Promise.reject(preferenceSourceError("model_input_invalid"));
        return input.records.withProjectAdmission(key.projectId!, "preference-source", () =>
          active.exit(() => withOwnerAdmission(key.extensionId, run)),
        );
      },
    }),
    queryProject: createProjectPreferenceQuery({
      local: input.local,
      open: input.open,
      store,
      targets: async (query) => ({ projectId: query.projectId, privateOwner: await privateSpace() }),
      recover: async (query, selected) => {
        for (const [id, intent] of Object.entries(intents()))
          if (
            preferenceProject(intent.key) === query.projectId &&
            (!query.extensionId || intent.key.extensionId === query.extensionId)
          )
            await withOwnerAdmission(intent.key.extensionId, () => cleanup(id, intent, selected));
      },
    }),
    usage: ({ extensionId, keyPrefix }: { extensionId: string; keyPrefix?: string }) =>
      withOwnerAdmission(extensionId, async () => {
        const privateOwner = await privateSpace();
        for (const [id, intent] of Object.entries(intents()))
          if (intent.key.extensionId === extensionId)
            await cleanup(id, intent, { projectId: preferenceProject(intent.key), privateOwner });
        const result = await input.measure(extensionId, privateOwner, keyPrefix);
        privateOwner?.signal.throwIfAborted();
        return result;
      }),
  };
};
