import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { createSqliteExtensionSettingsAppService } from "pstdio-db/sqlite";
import { extensionSettingRow } from "pstdio-db/sqlite";
import type { JsonObject } from "pstdio-records";
import {
  type ExtensionSettingsContext,
  settingDefinitionFor,
  settingOwnerFor,
  settingValueRecord,
} from "../../features/extensions/extension-settings-service";
import { requestHash } from "../records/identity";
import type { RecordsOwner, RecordsService } from "../records/types";
import { type PreferenceIdentity, preferenceSourceError } from "./preference-source";
import type { createCorePreferences } from "./preferences";

export const createSettingSourceFactory =
  (input: { preferences: ReturnType<typeof createCorePreferences>; records: RecordsService }) =>
  (options: {
    owner: RecordsOwner;
    context: ExtensionSettingsContext;
    key: string;
    identity: PreferenceIdentity;
    store: ReturnType<typeof createSqliteExtensionSettingsAppService>;
  }) => {
    const { identity, store } = options;
    const context = structuredClone(options.context);
    const owner = { ...options.owner, space: structuredClone(options.owner.space) };
    const definition = settingDefinitionFor(context, options.key);
    if (
      definition.scope !== "project" ||
      canonicalExtensionId(context.extensionId) !== context.extensionId ||
      owner.ownerId !== context.extensionId ||
      (owner.space && owner.space.type !== "project")
    )
      throw preferenceSourceError("model_source_changed");
    const settingOwner = { ...settingOwnerFor(context, definition), key: definition.key };
    const key = store.resolvePreferenceKey(settingOwner);
    if (!key || key.scope !== "project" || key.projectId !== owner.projectId || key.extensionId !== owner.ownerId)
      throw preferenceSourceError("model_source_changed");
    const pinnedKey = structuredClone(key);
    const mapping = requestHash(pinnedKey);
    const source = requestHash([owner.projectId, owner.ownerId, context, definition.key]);
    const checkMapping = () => {
      owner.signal?.throwIfAborted();
      if (requestHash(store.resolvePreferenceKey(settingOwner)) !== mapping)
        throw preferenceSourceError("model_source_changed");
    };
    return {
      async capture(options: { signal?: AbortSignal } = {}) {
        checkMapping();
        const captured = await input.preferences.readSource(pinnedKey, identity, options);
        checkMapping();
        input.preferences.checkSource(pinnedKey, identity, captured.revision);
        return {
          value: structuredClone(
            settingValueRecord(definition, captured.row ? extensionSettingRow(captured.row, settingOwner) : null),
          ),
          revision: { ...captured.revision, source },
        };
      },
      check(revision: JsonObject) {
        checkMapping();
        if (revision.source !== source) throw preferenceSourceError("model_source_changed");
        input.preferences.checkSource(pinnedKey, identity, revision);
      },
      watch(changed: () => void) {
        checkMapping();
        if (identity.signal.aborted) throw preferenceSourceError("model_read_stale");
        const wake = () => input.preferences.wakeSource(changed);
        const stops = [
          input.records.subscribeSpaceChanges(owner.projectId, (event) => {
            if (event.space.type === "local-unclaimed") return;
            if (event.origin === "reset" || event.kinds.includes("core/preference")) wake();
          }),
          identity.watch(wake),
          input.preferences.watchSource(wake),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
    };
  };
