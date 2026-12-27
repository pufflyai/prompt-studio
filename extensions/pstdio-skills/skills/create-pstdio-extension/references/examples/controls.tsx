import { projectCollectionItemId } from "@pstdio/sdk/data";
import { defineCommand, eventRef, params } from "@pstdio/sdk/extensions";
import { composeView, defineComponentView } from "@pstdio/sdk/extensions/components";

// Include storage when calling defineExtension.
export const storage = { kinds: { titles: { text: ["/value"] } } } as const;
const changed = eventRef<{ id: string }>({ extensionId: "acme.notes", id: "notes.changed" });
const save = defineCommand({
  id: "save-title",
  title: "Save title",
  params: { id: params.text({ required: true }), title: params.text({ required: true }) },
  async run(ctx, { id, title }) {
    const { records } = ctx.storage;
    const key = projectCollectionItemId(records.projectId, "titles", id);
    const saved = await records.commit({
      operationId: records.ids.create(),
      edits: [{ id: key, kind: "titles", replace: { value: title } }],
    });
    if (saved.state === "refused") throw new Error("Could not save title.");
    await ctx.events.emit(changed, { id });
    return { id, title };
  },
});

// This view can serve a routed Main view or any resource-bound inspector.
export const titleEditor = defineComponentView({
  id: "title-editor",
  title: "Note title",
  presentation: composeView("controls", ({ notice, actions, fields, footer }) => (
    <>
      {notice}
      {actions}
      {fields}
      {footer}
    </>
  )),
  source: {
    refreshEvents: [changed],
    async query(ctx, { renderer }) {
      const resource = renderer.resource!;
      const { records } = ctx.storage;
      const item = await records.get(projectCollectionItemId(records.projectId, "titles", resource.id));
      const title = item?.value.value;
      return {
        params: [
          { id: "title", type: "text", name: "Title", defaultValue: "" },
          { id: "id", type: "readOnly", name: "Note", value: resource.id },
        ],
        values: { title: typeof title === "string" ? title : (resource.label ?? "") },
      };
    },
    async onValueChange(ctx, { renderer, value }) {
      const outcome = await ctx.commands.execute(save.ref, {
        params: { id: renderer.resource!.id, title: String(value) },
      });
      if (outcome.status !== "success") throw new Error(outcome.reason ?? "Save failed");
    },
  },
});
export const commands = [save];
