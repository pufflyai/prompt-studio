import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, ActionBar } from "@pstdio/sdk/extensions/components";
import type { MarmaladeAction } from "./marmalade.types";
import { executeMarmalade } from "./marmalade-commands";
import { marmaladeChanged } from "./marmalade-events";
import { marmaladeDocumentId, marmaladeDocumentKind } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocument } from "./marmalade-storage";
import { marmaladeTools } from "./marmalade-tools";

export const marmaladeActionBar = defineView({
  id: "marmalade-rail",
  title: l10n("marmalade.tools.title", "Marmalade tools"),
  body: {
    kind: "composed",
    render: () => (
      <ActionBar refreshEvents={[marmaladeChanged]}>
        {(ctx, { renderer }) =>
          inMarmaladeOrder(ctx.projectId, async () => {
            // The Documents page has nothing to draw on. The tools stay in place there, so the page does not jump.
            const drawing = renderer.resource?.type === marmaladeDocumentKind.id;
            const documentId = marmaladeDocumentId(renderer.resource);
            const { state } = await readMarmaladeDocument(ctx.storage, documentId);
            return marmaladeTools.map((tool) => (
              <Action
                key={tool.id}
                id={tool.id}
                label={tool.label}
                icon={tool.icon}
                selected={drawing && state.tool === tool.id}
                disabled={!drawing}
                command={executeMarmalade.ref}
                params={{ action: { type: "tool", tool: tool.id } satisfies MarmaladeAction, documentId }}
              />
            ));
          })
        }
      </ActionBar>
    ),
  },
});
