import { expect, test } from "bun:test";
import type { ViewContribution } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { deleteDeployedMachine } from "./deployed-selection";
import { deployedMachineKind } from "./resources";

test("Delete belongs to the machine, so its pages and rows each offer it once", () => {
  const subjects = (extension.views ?? []).flatMap((view: ViewContribution) =>
    (view.content ?? []).flatMap((item) =>
      item.kind === "action" && item.command.id === deleteDeployedMachine.id ? [item.subject] : [],
    ),
  );
  expect(subjects).toEqual([deployedMachineKind.ref]);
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
