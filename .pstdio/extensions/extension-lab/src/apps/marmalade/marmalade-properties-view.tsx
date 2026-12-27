import { l10n } from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";
import { marmaladeControls } from "./marmalade-controls";
import { marmaladeChanged } from "./marmalade-events";
import { mutateMarmalade } from "./marmalade-mutations";
import { findMarmaladeControl, marmaladeControlId, marmaladePropertyValues } from "./marmalade-property-values";
import { marmaladeDocumentId } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocument } from "./marmalade-storage";

const propertiesLayout = composeView("controls", ({ notice, actions, fields, footer }) => (
  <>
    {notice}
    {actions}
    {fields}
    {footer}
  </>
));

export const marmaladeProperties = defineComponentView({
  id: "marmalade-properties",
  title: l10n("views.marmaladeProperties", "Properties"),
  presentation: propertiesLayout,
  source: {
    density: "compact",
    refreshEvents: [marmaladeChanged],
    query: (ctx, { renderer }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        const { state } = await readMarmaladeDocument(ctx.storage, marmaladeDocumentId(renderer.resource));
        const ids = state.selectedIds;
        const groups = marmaladeControls(state, ids);
        return {
          groups: groups.map(({ controls, ...group }) => ({
            ...group,
            collapsible: true,
            params: controls.map(({ param }) => ({ ...param, id: marmaladeControlId(ids, param.id) })),
          })),
          values: marmaladePropertyValues(state, ids),
        };
      }),
    onValueChange: (ctx, { renderer, controlId: id, value }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        const documentId = marmaladeDocumentId(renderer.resource);
        const { state } = await readMarmaladeDocument(ctx.storage, documentId);
        const control = findMarmaladeControl(state, id);
        if (!control) throw new Error("This property is no longer available");
        await mutateMarmalade(ctx, {
          documentId,
          action: control.edit(value),
          operationId: ctx.storage.records.ids.create(),
          controlId: control.param.type === "actions" ? undefined : id,
        });
      }),
  },
});
