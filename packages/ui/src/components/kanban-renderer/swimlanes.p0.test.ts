import { expect, test } from "bun:test";
import { isCollectionViewDirty } from "../collection-view/use-collection-views";
import { groupDropFeedback } from "./board-drop";
import { nearPageEnd } from "./swimlane-paging";
import { buildSwimlanes, canDropInLane, cleanSwimlanes } from "./swimlanes";
import { type AttributeDescriptor, DEFAULT_KANBAN_RENDERER_SETTINGS } from "./types";

const track: AttributeDescriptor = {
  id: "track",
  label: "Track",
  groupable: true,
  type: { kind: "enum", options: ["web", "ios", "api"].map((value) => ({ value, label: value })) },
};
const settings = {
  ...DEFAULT_KANBAN_RENDERER_SETTINGS,
  columnGrouping: "status",
  rowGrouping: "priority",
  swimlanes: { field: "track", values: ["ios", "web"] },
};
const rows = ["web", "ios", "api", ""].map((value, id) => ({
  id: String(id),
  title: value,
  attributes: { track: value },
}));
const items = rows.map(({ id, title }) => ({ id, cardProps: { title } }));
const base = {
  label: "Todo",
  id: "todo",
  items,
  canCreate: false,
  actions: [],
  count: 45,
  groups: [{ key: "high", label: "High", items, count: 45 }],
};
const columns = [base, { ...base, id: "done", label: "Done", groups: [], items: [], count: 0 }];

test("chosen lanes align empty drop cells and partition nested groups without losing unassigned cards", () => {
  const lanes = buildSwimlanes(settings, [track], rows, columns)!;
  expect(lanes.map((lane) => lane.label)).toEqual(["ios", "web", "Other", "No track"]);
  expect(lanes.map((lane) => lane.columns[0].groups?.[0].count)).toEqual([1, 1, 1, 1]);
  expect(lanes.flatMap((lane) => lane.columns[0].items.map((item) => item.id))).toEqual(["1", "0", "2", "3"]);
  expect(lanes.every((lane) => lane.columns[1].items.length === 0)).toBe(true);
  expect(lanes.at(-1)?.value).toBe("");
});
test("no swimlane layout in list mode or after a field disappears", () => {
  expect(buildSwimlanes({ ...settings, viewMode: "list" }, [track], rows, columns)).toBeUndefined();
  expect(buildSwimlanes(settings, [], rows, columns)).toBeUndefined();
});

test("Other accepts its own cards without assigning an ambiguous value", () => {
  const lanes = buildSwimlanes(settings, [track], rows, columns)!;
  expect(canDropInLane(lanes[2], "1")).toBe(false);
  expect(canDropInLane(lanes[2], "2")).toBe(true);
  expect(canDropInLane(lanes[1], "2")).toBe(true);
});
test("views without a lane default to None and require opting into the extension lane", () => {
  const view = {
    id: "test",
    title: "Test",
    settings: DEFAULT_KANBAN_RENDERER_SETTINGS,
    filter: { conjunction: "and" as const, rules: [] },
    sorts: [],
  };
  expect(isCollectionViewDirty(view, { ...view, settings: { ...view.settings, swimlanes: null } })).toBe(false);
  expect(isCollectionViewDirty(view, { ...view, settings: { ...view.settings, swimlanes: "extension" } })).toBe(true);
  expect(isCollectionViewDirty(view, { ...view, settings })).toBe(true);
});
test("a static or horizontally panned board cannot request every continuation", () => {
  expect(nearPageEnd({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 })).toBe(false);
  expect(nearPageEnd({ scrollTop: 20, scrollHeight: 960, clientHeight: 300 })).toBe(false);
  expect(nearPageEnd({ scrollTop: 625, scrollHeight: 960, clientHeight: 300 })).toBe(true);
});
test("a draft drops stale options and clears a removed field", () => {
  expect(
    cleanSwimlanes(settings, [{ ...track, type: { kind: "enum", options: [{ label: "Web", value: "web" }] } }]),
  ).toEqual({ field: "track", values: ["web"] });
  expect(cleanSwimlanes(settings, [])).toBeNull();
  expect(cleanSwimlanes(settings, [track])).toBe(settings.swimlanes);
});

test("losing the final explicit option disables lanes without opting into other tracks", () => {
  const removed = { ...settings, swimlanes: { field: "track", values: ["gone"] } };
  expect(cleanSwimlanes(removed, [track])).toBeNull();
  expect(buildSwimlanes(removed, [track], rows, columns)).toBeUndefined();
  const all = { ...settings, swimlanes: { field: "track" } };
  expect(cleanSwimlanes(all, [track])).toBe(all.swimlanes);
});

test("drop feedback frames a collapsed group by itself", () => {
  const group = base.groups[0];
  const header = { key: "header", group };
  expect(groupDropFeedback(group, header)).toMatchObject({ "data-drop-first": true, "data-drop-last": true });
  expect(groupDropFeedback(undefined, header)).toBeUndefined();
});

test("a real enum value matching the unassigned label keeps its own lane and drop value", () => {
  const field: AttributeDescriptor = {
    ...track,
    type: { kind: "enum", options: [{ value: "No track", label: "Untriaged" }] },
  };
  const collision = { ...rows[0]!, attributes: { track: "No track" } };
  const lanes = buildSwimlanes(
    { ...settings, swimlanes: { field: "track" } },
    [field],
    [collision, rows[3]!],
    columns,
  )!;
  expect(lanes.map((lane) => [lane.label, lane.value, lane.count])).toEqual([
    ["Untriaged", "No track", 1],
    ["No track", "", 1],
  ]);
});
