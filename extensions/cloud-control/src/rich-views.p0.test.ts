import { expect, test } from "bun:test";
import type { ViewContribution } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { deleteDeployedMachine } from "./deployed-selection";
import { deployedMachineKind } from "./resources";

test("each deployed machine detail owns Delete and the table offers it once per row", () => {
  const controls = (extension.views ?? []).flatMap((view: ViewContribution) =>
    (view.content ?? []).flatMap((item) =>
      item.kind === "action" && item.command.id === deleteDeployedMachine.id
        ? [{ view: view.id, subject: item.subject }]
        : [],
    ),
  );
  expect(
    controls
      .filter((action) => action.subject === "view")
      .map((action) => action.view)
      .sort(),
  ).toEqual(["test-output", "workspace-logs", "workspace-monitoring-detail"]);
  expect(controls.filter((action) => action.subject !== "view").map((action) => action.subject)).toEqual([
    deployedMachineKind.ref,
  ]);
});

test.each([
  { metadata: { canOpenPreview: true }, rows: ["preview", "refresh"] },
  { metadata: { projectPreview: true, canOpenPreview: false }, rows: ["preview", "refresh"] },
  { metadata: { canOpenPreview: false, canStop: true }, rows: ["stop", "refresh"] },
])("a machine page offers the controls its machine supports (%j)", async ({ metadata, rows }) => {
  const views: readonly ViewContribution[] = extension.views;
  const live = views.find((view) => view.id === "test-output")?.content?.find((item) => item.kind === "live");
  if (live?.kind !== "live" || !live.query) throw new Error("Expected live machine controls");
  const snapshot = await live.query(
    {} as never,
    { renderer: { resource: { type: deployedMachineKind.id, id: "machine", metadata } } } as never,
  );
  expect(snapshot.content[0]?.rows.map((row) => row.id)).toEqual([...rows]);
});
