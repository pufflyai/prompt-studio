import { extensionCollectionSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { isValidLocalContributionId, localContributionIdGrammar } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { declaredCreateCommandIds } from "../../workbench/create-command-ids";
import { refreshEventIds } from "../../workbench/metadata/workbench-extension-metadata-normalizers";
import { createDiagnostic } from "../diagnostics";
import type { Accumulator } from "./accumulator";

const id = z.string().min(1);
const owner = { id, extensionId: id.optional() };
const command = z.object({ ...owner, kind: z.literal("command") });
const declaration = extensionCollectionSchema
  .pick({ title: true, defaultQuery: true })
  .extend({
    id,
    ref: z.object({ ...owner, kind: z.literal("collection") }),
    fields: command,
    query: command,
    refreshEvents: z
      .array(
        z.union([
          z.object({ ...owner, kind: z.literal("event") }),
          z
            .string()
            .regex(/^[^.]+\..+/)
            .transform((value) => value as `${string}.${string}`),
        ]),
      )
      .optional(),
  })
  .strict();

export const normalizeCollections = (runtime: Accumulator) => {
  const creates = declaredCreateCommandIds({
    views: runtime.views.map(({ extensionId, contribution }) => ({ extensionId, body: contribution.body })),
    keybindings: runtime.keybindings.map(({ extensionId, contribution, action }) => ({
      extensionId,
      layer: contribution.layer,
      action,
    })),
  });
  for (const { id: extensionId, definition, sourcePath } of runtime.extensions) {
    const collections = definition.collections;
    if (!Array.isArray(collections)) continue;
    const reject = (message: string) =>
      runtime.diagnostics.push(createDiagnostic({ extensionId, code: "invalid_collection", message }));
    const owned = (ref: { extensionId?: string }) =>
      canonicalExtensionId(ref.extensionId ?? extensionId) === extensionId;
    const read = (ref: z.infer<typeof command>, schema = false) => {
      if (!owned(ref)) return;
      const record = runtime.commands.find((item) => item.extensionId === extensionId && item.localId === ref.id);
      if (
        !record?.readOnly ||
        creates.has(record.id) ||
        (schema && Object.values(record.params).some((param) => param.required)) ||
        record.mutating ||
        record.resourceMutation ||
        record.requiresOwnerConfirmation ||
        record.confirmation ||
        record.stream ||
        record.copyResultToClipboard ||
        runtime.boardLaneCommands?.has(record.id)
      )
        return;
      return record.id;
    };
    for (const entry of collections) {
      const parsed = declaration.safeParse(entry);
      if (!parsed.success || parsed.data.id !== parsed.data.ref.id || !owned(parsed.data.ref)) {
        reject("A collection must have a valid local reference, commands and query defaults.");
        continue;
      }
      const { id: localId, fields, query, title, defaultQuery, refreshEvents } = parsed.data;
      if (!isValidLocalContributionId(localId)) {
        runtime.diagnostics.push(
          createDiagnostic({
            extensionId,
            sourcePath,
            code: "extension_contribution_id_invalid",
            message: `Collection id "${localId}" is invalid. Use ${localContributionIdGrammar}.`,
          }),
        );
        continue;
      }
      if (collections.filter((other) => other?.id === localId).length > 1) {
        reject(`Duplicate collection "${localId}".`);
        continue;
      }
      const fieldsCommandId = read(fields, true);
      const queryCommandId = read(query);
      if (!fieldsCommandId || !queryCommandId || fieldsCommandId === queryCommandId) {
        reject(`Collection "${localId}" requires local read-only fields and query commands.`);
        continue;
      }
      runtime.collections ??= [];
      runtime.collections.push({
        id: `${extensionId}.collection.${localId}`,
        extensionId,
        localId,
        title,
        fieldsCommandId,
        queryCommandId,
        defaultQuery,
        refreshEventIds: refreshEventIds(refreshEvents, extensionId),
      });
    }
  }
};
