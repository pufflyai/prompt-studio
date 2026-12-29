import { expect, test } from "bun:test";
import extension from "../extension";
import { deleteDeployedMachine } from "./deployed-selection";
import { deployedMachineKind } from "./resources";

test("Delete belongs to the machine, so its pages and rows each offer it once", () => {
  const kinds = (extension.resourceActions ?? []).flatMap((action) =>
    action.command.id === deleteDeployedMachine.id ? [action.resource] : [],
  );
  expect(kinds).toEqual([deployedMachineKind.ref]);
  const inViews = extension.views.flatMap((view) =>
    (view.content ?? []).filter((item) => item.kind === "action" && item.command.id === deleteDeployedMachine.id),
  );
  expect(inViews).toEqual([]);
});

test.each([
  { metadata: { canOpenPreview: true }, rows: ["preview", "refresh"] },
  { metadata: { projectPreview: true, canOpenPreview: false }, rows: ["preview", "refresh"] },
  { metadata: { canOpenPreview: false, canStop: true }, rows: ["stop", "refresh"] },
])("a machine page offers the controls its machine supports (%j)", async ({ metadata, rows }) => {
  const live = extension.views
    .find((view) => view.id === "deployed-machine")
    ?.content?.find((item) => item.kind === "live");
  if (live?.kind !== "live" || !live.query) throw new Error("Expected live machine controls");
  const snapshot = await live.query(
    {} as never,
    { renderer: { resource: { type: deployedMachineKind.id, id: "machine", metadata } } } as never,
  );
  expect(snapshot.content[0]?.rows.map((row) => row.id)).toEqual([...rows]);
});
