import { extensionCollectionSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { z } from "zod";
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
  for (const { id: extensionId, definition } of runtime.extensions) {
    const collections = definition.collections;
    if (!collections) continue;
    const reject = (message: string) =>
      runtime.diagnostics.push(createDiagnostic({ extensionId, code: "invalid_collection", message }));
    const owned = (ref: { extensionId?: string }) =>
      canonicalExtensionId(ref.extensionId ?? extensionId) === extensionId;
    const read = (ref: z.infer<typeof command>) => {
      if (!owned(ref)) return;
      const record = runtime.commands.find((item) => item.extensionId === extensionId && item.localId === ref.id);
      if (
        !record?.readOnly ||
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
      if (collections.filter((other) => other.id === localId).length > 1) {
        reject(`Duplicate collection "${localId}".`);
        continue;
      }
      const fieldsCommandId = read(fields);
      const queryCommandId = read(query);
      if (!fieldsCommandId || !queryCommandId) {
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
