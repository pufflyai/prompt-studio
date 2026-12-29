import { expect, test } from "bun:test";
import extension from "../../extension";

test("the four React entries retain their original identities, files and capability boundaries", () => {
  const actual = extension.views.flatMap(({ id, body }) =>
    body.kind === "webview" ? [[id, body.entry.path, body.capabilities]] : [],
  );
  expect(actual).toEqual([
    ["ticket-status-settings", "./views/status-settings-panel.tsx", ["commands.execute", "editing.session"]],
    ["ticket-tags-settings", "./views/tags-settings-panel.tsx", ["commands.execute", "editing.session"]],
    ["ticket-requests", "./views/ticket-review-requests.tsx", ["commands.execute", "commands.query"]],
    ["timeline-settings", "./views/milestones-settings-panel.tsx", ["commands.execute", "commands.query"]],
  ]);
});

test("one Tickets board keeps its paging, identity and actions, and can clean itself up", () => {
  const boards = extension.views.filter((view) => view.id === "tickets");
  expect(boards).toHaveLength(1);
  expect(boards[0]?.content).toContainEqual(
    expect.objectContaining({
      kind: "action",
      command: expect.objectContaining({ id: "cleanup-board" }),
      placement: "menu",
    }),
  );
  const body = boards[0]?.body;
  if (body?.kind !== "kanban") throw new Error("Tickets board missing");
  expect(body).toMatchObject({ queryMode: "paged", initialPageSize: 50, supportsFieldsOnly: true });
  // Bun writes expect.any() matchers into the received object, which other test files share.
  expect(
    [body.onMove, body.onAttributeChange, body.onRowActivate, body.onColumnAction].map((run) => typeof run),
  ).toEqual(Array(4).fill("function"));
});
