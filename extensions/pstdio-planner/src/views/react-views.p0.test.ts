import { expect, test } from "bun:test";
import extension from "../../extension";

test("the four React entries retain their original identities, files and capability boundaries", () => {
  const actual = extension.views.flatMap(({ id, body }) =>
    body.kind === "webview" ? [[id, body.entry.path, body.capabilities]] : [],
  );
  expect(actual).toEqual([
    ["ticket-status-settings", "./src/views/status-settings-panel.tsx", ["commands.execute", "editing.session"]],
    ["ticket-tags-settings", "./src/views/tags-settings-panel.tsx", ["commands.execute", "editing.session"]],
    ["ticket-requests", "./src/views/ticket-review-requests.tsx", ["commands.execute", "commands.query"]],
    ["timeline-settings", "./src/views/milestones-settings-panel.tsx", ["commands.execute", "commands.query"]],
  ]);
});

test("one Tickets board composes its parts without changing its paging, identity or actions", () => {
  const boards = extension.views.filter((view) => view.id === "tickets");
  expect(boards).toHaveLength(1);
  expect(boards[0]).toMatchObject({
    presentation: {
      kind: "kanban",
      layout: ["toolbar", "content", "dialog"],
      card: ["heading", "title", "properties"],
    },
  });
  expect(boards[0]?.body).toMatchObject({
    kind: "kanban",
    queryMode: "paged",
    initialPageSize: 50,
    supportsFieldsOnly: true,
    onMove: expect.any(Function),
    onAttributeChange: expect.any(Function),
    onRowActivate: expect.any(Function),
    onColumnAction: expect.any(Function),
  });
});
