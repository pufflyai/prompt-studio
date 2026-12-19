import { expect, test } from "bun:test";
import { createWorkbench, type WorkbenchWidgetPlacement } from "../../model";
import { isPlacementEligibleForRegion } from "../../model/registries/layout/panel-widget-eligibility";
import { sharedTabActions } from "./region-tabs-visibility";

test("only fixed tabs sharing a horizontal action bar put controls in the tab strip", () => {
  const { views } = createWorkbench();
  const body = { kind: "react", render: () => null } as const;
  const items = ["first", "second"];
  for (const id of items) views.registerView({ id, title: id, body, header: { viewId: "actions" } });
  const slots = items.map(
    (id) =>
      ({
        id,
        region: "main",
        item: { kind: "view", view: { kind: "view", id }, presence: "open" },
      }) as const,
  );
  const page = {
    id: "book",
    ref: { kind: "page", id: "book" },
    path: "book",
    modeId: "project",
    main: { kind: "panels", fixedTabs: true },
    slots,
  } as const;
  expect(sharedTabActions(page, views)).toBe(false);
  views.registerView({ id: "actions", title: "Actions", body: { ...body, actionBarOrientation: "horizontal" } });
  expect(sharedTabActions(page, views)).toBe(true);
  expect(sharedTabActions({ ...page, main: { kind: "panels" } }, views)).toBe(false);
  expect(
    sharedTabActions(
      {
        ...page,
        slots: [
          ...slots,
          { ...slots[0]!, id: "extra", item: { kind: "view", view: { kind: "view", id: "other" }, presence: "open" } },
        ],
      },
      views,
    ),
  ).toBe(false);
});

test.each(["side", "secondary"] as const)("%s tabs stay eligible after leaving their resource page", (region) => {
  const workbench = createWorkbench();
  workbench.layout.registerWidget({ id: "manual", region, rendererId: "manual", title: "Manual tab" });
  const placement: WorkbenchWidgetPlacement = {
    widgetId: "manual",
    contributionId: "manual",
    role: "sub-panel",
    ownerResourceKey: "workspace:source",
  };
  expect(isPlacementEligibleForRegion(workbench, region, placement)).toBe(true);
  expect(isPlacementEligibleForRegion(workbench, region, placement, { type: "ticket", id: "next" })).toBe(true);
  expect(isPlacementEligibleForRegion(workbench, "main", placement)).toBe(false);
});
