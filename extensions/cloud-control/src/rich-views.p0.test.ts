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
