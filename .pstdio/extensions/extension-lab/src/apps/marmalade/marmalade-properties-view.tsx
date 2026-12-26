import { l10n } from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";
import { marmaladeControls } from "./marmalade-controls";
import { marmaladeChanged } from "./marmalade-events";
import { mutateMarmalade } from "./marmalade-mutations";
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

// An ID names the layers it was shown for, so an edit that arrives after the selection moved still reaches them.
const separator = "|";
const controlId = (ids: string[], property: string) => `${ids.join(",")}${separator}${property}`;
const parseControlId = (id: string) => {
  const end = id.lastIndexOf(separator);
  return { ids: id.slice(0, end).split(",").filter(Boolean), property: id.slice(end + 1) };
};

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
            params: controls.map(({ param }) => ({ ...param, id: controlId(ids, param.id) })),
          })),
          values: Object.fromEntries(
            groups.flatMap(({ controls }) =>
              controls.flatMap(({ param, value }) =>
                value === undefined ? [] : [[controlId(ids, param.id), value] as const],
              ),
            ),
          ),
        };
      }),
    onValueChange: (ctx, { renderer, controlId: id, value }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        const documentId = marmaladeDocumentId(renderer.resource);
        const { ids, property } = parseControlId(id);
        const { state } = await readMarmaladeDocument(ctx.storage, documentId);
        const control = marmaladeControls(state, ids)
          .flatMap((group) => group.controls)
          .find(({ param }) => param.id === property);
        if (!control) throw new Error("This property is no longer available");
        await mutateMarmalade(ctx, {
          documentId,
          action: control.edit(value),
          operationId: ctx.storage.ids.create(),
          controlId: control.param.type === "actions" ? undefined : id,
        });
      }),
  },
});
