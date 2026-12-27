import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { mutateMarmalade } from "./marmalade-mutations";
import { documentParam, marmaladeDocumentId } from "./marmalade-refs";
import { inMarmaladeOrder } from "./marmalade-storage";

/** Inline rename needs its text as a parameter of its own, which the general edit command does not have. */
export const renameMarmaladeLayer = defineCommand({
  id: "marmalade.layers.rename",
  title: l10n("commands.marmaladeRenameLayer", "Rename layer"),
  cli: { path: ["marmalade", "layers", "rename"] },
  mutating: true,
  params: { id: params.text({ required: true }), name: params.text({ required: true }), ...documentParam },
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      await mutateMarmalade(ctx, {
        documentId: marmaladeDocumentId(ctx.resource, input.documentId),
        action: { type: "properties", id: input.id, changes: { name: input.name } },
        operationId: ctx.storage.records.ids.create(),
      });
      return { id: input.id, name: input.name };
    }),
});
