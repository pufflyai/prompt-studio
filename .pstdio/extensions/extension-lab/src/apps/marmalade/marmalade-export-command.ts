import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { documentParam, marmaladeDocumentId, marmaladeDocumentKind } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocument } from "./marmalade-storage";
import { renderMarmaladeDocument } from "./marmalade-svg";

export const exportMarmalade = defineCommand({
  id: "marmalade.export",
  title: l10n("commands.marmaladeExport", "Export Marmalade SVG"),
  cli: { path: ["marmalade", "export"] },
  params: documentParam,
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      const documentId = marmaladeDocumentId(ctx.resource, input.documentId);
      if (
        ctx.resource &&
        (ctx.resource.type !== marmaladeDocumentKind.id ||
          ctx.resource.id !== documentId ||
          (ctx.resource.extensionId && ctx.resource.extensionId !== ctx.extensionId) ||
          (ctx.resource.projectId && ctx.resource.projectId !== ctx.projectId))
      )
        throw new Error("This Marmalade document is not available in the current project.");
      const { state } = await readMarmaladeDocument(ctx.storage, documentId);
      const svg = await renderMarmaladeDocument(ctx, state);
      ctx.signal.throwIfAborted();
      const name =
        [...state.document.title]
          .map((character) => (character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? "-" : character))
          .join("")
          .replace(/[<>:"/\\|?*]/g, "-")
          .trim()
          .replace(/\s+/g, "-")
          .replace(/[. ]+$/, "")
          .toLowerCase() || "marmalade";
      return { fileName: `${name}.svg`, mimeType: "image/svg+xml", svg };
    }),
});
