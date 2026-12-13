import type { createSqliteExtensionSettingsAppService } from "pstdio-db/sqlite";
import { jsonSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { settingDefinitionFor, settingOwnerFor } from "../../features/extensions/extension-settings-service";
import { ownerKey, requestHash } from "../records/identity";
import type { RecordModelInputCaptureContext } from "../records/read-model-input-context";
import { type RecordModelInputPort, recordModelError } from "../records/read-model-inputs";
import type { RecordsOwner } from "../records/types";
import type { PreferenceIdentity } from "./preference-source";
import type { createCorePreferences } from "./preferences";
import type { createSettingSourceFactory } from "./setting-source";

export interface SettingModelInputOptions {
  identity: PreferenceIdentity;
  store: ReturnType<typeof createSqliteExtensionSettingsAppService>;
}
const witnessSchema = z
  .object({
    scope: z.string(),
    settings: z.array(
      z
        .object({
          name: z.string(),
          owner: z
            .object({
              owner_type: z.literal("extension_instance"),
              owner_id: z.string(),
              extension_id: z.string(),
              key: z.string(),
            })
            .strict(),
          revision: z.record(z.string(), jsonSchema),
        })
        .strict(),
    ),
  })
  .strict();
const scope = (owner: RecordsOwner) => requestHash([ownerKey(owner), owner.ownerId]);

/** The declaration owner checks its runtime proof before this port checks the sealed setting-slot metadata. */
export const createSettingModelInputs = (
  input: SettingModelInputOptions & {
    preferences: ReturnType<typeof createCorePreferences>;
    source: ReturnType<typeof createSettingSourceFactory>;
  },
) => {
  const sources = (
    owner: RecordsOwner,
    bundle: Parameters<RecordModelInputPort["capture"]>[0]["bundle"],
    context: RecordModelInputCaptureContext,
  ) =>
    Object.entries(bundle.inputs ?? {}).flatMap(([name, descriptor]) => {
      if (descriptor.source === "parameter" || !("setting" in descriptor.source)) return [];
      const settings = context.settingsContext;
      if (!settings) throw recordModelError("model_source_changed", "The captured runtime has no settings context");
      const definition = settingDefinitionFor(settings, descriptor.source.setting);
      if (definition.type !== descriptor.type)
        throw recordModelError("model_input_invalid", "Setting input type differs from its declaration");
      return [
        {
          name,
          optional: descriptor.optional,
          owner: { ...settingOwnerFor(settings, definition), key: definition.key },
          source: input.source({
            owner,
            context: settings,
            key: definition.key,
            identity: input.identity,
            store: input.store,
          }),
        },
      ];
    });
  return {
    async capture(request) {
      request.signal?.throwIfAborted();
      const parameters = structuredClone(request.parameters);
      const settings = [];
      const selectedSources = sources(request.owner, request.bundle, request.context);
      for (const selected of selectedSources) {
        if (Object.hasOwn(parameters, selected.name))
          throw recordModelError("model_input_invalid", "Caller input cannot replace a setting source");
        const captured = await selected.source.capture({ signal: request.signal });
        if (captured.value.value === undefined) {
          if (!selected.optional) throw recordModelError("model_input_invalid", "A required setting has no value");
        } else parameters[selected.name] = jsonSchema.parse(captured.value.value);
        settings.push({ name: selected.name, owner: selected.owner, revision: captured.revision });
      }
      request.signal?.throwIfAborted();
      for (const [index, selected] of selectedSources.entries()) selected.source.check(settings[index]!.revision);
      return { parameters, revision: { scope: scope(request.owner), settings }, async close() {} };
    },
    check(owner, revision) {
      const parsed = witnessSchema.safeParse(revision);
      if (!parsed.success || parsed.data.scope !== scope(owner)) throw recordModelError("model_source_changed");
      for (const witness of parsed.data.settings) {
        const key = input.store.resolvePreferenceKey(witness.owner);
        if (
          !key ||
          key.scope !== "project" ||
          key.projectId !== owner.projectId ||
          key.extensionId !== owner.ownerId ||
          witness.owner.extension_id !== owner.ownerId
        )
          throw recordModelError("model_source_changed");
        input.preferences.checkSource(key, input.identity, witness.revision);
      }
    },
    watch(owner, bundle, changed, context) {
      const selected = sources(owner, bundle, context);
      // These sources share the same preference, project-space and identity notification owners.
      return selected[0]?.source.watch(changed) ?? (() => {});
    },
  } satisfies RecordModelInputPort;
};
