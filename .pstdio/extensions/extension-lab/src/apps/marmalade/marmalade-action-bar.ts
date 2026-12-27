import { l10n } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { actionBarPresentation } from "../../presentations";
import type { MarmaladeAction } from "./marmalade.types";
import { executeMarmalade } from "./marmalade-commands";
import { marmaladeChanged } from "./marmalade-events";
import { marmaladeDocumentId, marmaladeDocumentKind } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocument } from "./marmalade-storage";
import { marmaladeTools } from "./marmalade-tools";

export const marmaladeActionBar = defineComponentView({
  id: "marmalade-rail",
  title: l10n("marmalade.tools.title", "Marmalade tools"),
  presentation: actionBarPresentation,
  source: {
    refreshEvents: [marmaladeChanged],
    query: (ctx, { renderer }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        // The Documents page has nothing to draw on. The tools stay in place there, so the page does not jump.
        const drawing = renderer.resource?.type === marmaladeDocumentKind.id;
        const documentId = marmaladeDocumentId(renderer.resource);
        const { state } = await readMarmaladeDocument(ctx.storage, documentId);
        return {
          items: marmaladeTools.map((tool) => ({
            id: tool.id,
            label: tool.label,
            icon: tool.icon,
            selected: drawing && state.tool === tool.id,
            disabled: !drawing,
            action: {
              kind: "command",
              target: {
                command: executeMarmalade.ref,
                params: { action: { type: "tool", tool: tool.id } satisfies MarmaladeAction, documentId },
              },
            },
          })),
        };
      }),
  },
});
