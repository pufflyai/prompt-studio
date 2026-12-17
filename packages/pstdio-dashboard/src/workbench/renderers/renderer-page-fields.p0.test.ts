import { expect, test } from "bun:test";
import {
  kanbanPageFields,
  kanbanSearchFields,
  plannerPageSettings,
  rendererPagePresentation,
  tablePageFields,
  tableSearchFields,
} from "./renderer-page-fields";

test("query presentation uses the same labels and empty groups as resolved native controls", () => {
  expect(
    rendererPagePresentation([
      { id: "state", label: "État", type: { kind: "enum", options: [{ value: "open", label: "Ouvert" }] } },
      { id: "title" },
    ]),
  ).toEqual({
    state: { emptyGroup: "No état", options: [{ value: "open", label: "Ouvert" }] },
    title: { emptyGroup: "No title" },
  });
});

test("table pages include hidden grouping fields but omit hidden bodies", () => {
  expect(
    tableSearchFields([{ id: "title" }, { id: "status", hidden: true }, { id: "body" }], { hiddenColumns: ["body"] }),
  ).toEqual(["title"]);
  expect(
    tablePageFields([{ id: "title" }, { id: "status", hidden: true }, { id: "body" }], {
      hiddenColumns: ["body"],
      grouping: "status",
    }),
  ).toEqual(["title", "status"]);
});
test("board pages include displayed badge data and list short ids", () => {
  expect(kanbanSearchFields({ displayProperties: ["people"], viewMode: "list" })).toEqual(["title", "people", "id"]);
  expect(
    kanbanPageFields([{ id: "people", display: { kind: "badge-list", itemsAttributeId: "peopleItems" } }], {
      displayProperties: ["people"],
      columnGrouping: "status",
      rowGrouping: "none",
      viewMode: "list",
    }),
  ).toEqual(["title", "people", "status", "id", "peopleItems"]);
});

test("resource list pages include every sub-grouping field so rows land in their groups", () => {
  expect(
    kanbanPageFields([], {
      viewMode: "list",
      columnGrouping: "region",
      rowGrouping: "none",
      subGroupings: ["channel", "severity"],
      displayProperties: [],
    }).sort(),
  ).toEqual(["channel", "id", "region", "severity", "title"]);
});

test("board pages request the swimlane field even when hidden on cards", () => {
  expect(
    kanbanPageFields([], {
      viewMode: "board",
      columnGrouping: "status",
      rowGrouping: "priority",
      swimlanes: { field: "track" },
      displayProperties: [],
    }),
  ).toContain("track");
});

test("reordering swimlanes preserves the loaded Planner window", () => {
  const projection = (values: string[]) =>
    plannerPageSettings({
      viewMode: "board",
      columnGrouping: "status",
      rowGrouping: "priority",
      displayProperties: [],
      swimlanes: { field: "track", values },
    });
  expect(projection(["web", "mobile"])).toEqual(projection(["mobile", "web"]));
  expect(projection(["web"]).swimlanes).toEqual({ field: "track" });
});
