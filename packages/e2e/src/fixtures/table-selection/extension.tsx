import { defineCommand, defineExtension, definePage, defineView, params, workbenchModes } from "@pstdio/sdk/extensions";
import { Action, Table } from "@pstdio/sdk/extensions/components";

const archive = defineCommand({
  id: "archive",
  title: "Archive tasks",
  params: { rowIds: params.list({ label: "Tasks", required: true }) },
  run(ctx, input) {
    ctx.notify.toast({ type: "success", message: `Archived ${input.rowIds.join(", ")}` });
    return input.rowIds;
  },
});
// Without queryMode "paged", the table owns its rows, selection and paging.
const table = defineView({
  id: "tasks",
  title: "Tasks",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          columns={[{ id: "title", label: "Title" }]}
          query={() => ({
            rows: [
              { id: "alpha", values: { title: "Alpha" } },
              { id: "beta", values: { title: "Beta" } },
            ],
          })}
        />
        <Action subject="rows" label="Archive" command={archive.ref} />
      </>
    ),
  },
});
const page = definePage({
  id: "tasks",
  title: "Tasks",
  path: "tasks",
  mode: workbenchModes.project,
  main: { kind: "view", view: table.ref, cardinality: "one" },
  slots: [],
});
export default defineExtension({ commands: [archive], views: [table], pages: [page] });
