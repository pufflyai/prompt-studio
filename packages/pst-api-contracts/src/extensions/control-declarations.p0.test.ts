import { expect, test } from "bun:test";
import type { ControlsQueryResult } from "../extension-kernel";
import { supportedControls } from "./control-declaration-fixtures";
import { controlsQueryResultSchema } from "./control-declarations";

test.each(Object.values(supportedControls))("round-trips supported controls: $type", (control) => {
  expect(controlsQueryResultSchema.parse(JSON.parse(JSON.stringify({ params: [control] })))).toEqual({
    params: [control],
  });
});

test("accepts serializable controls and groups", () => {
  const result: ControlsQueryResult = {
    groups: [
      {
        id: "details",
        title: "Details",
        params: [
          { id: "title", name: "Title", type: "text", defaultValue: "" },
          { id: "position", name: "Position", type: "vector", defaultValue: { x: 2, y: 3 } },
          {
            id: "status",
            name: "Status",
            type: "selection",
            defaultValue: "new",
            options: [{ id: "new", name: "New" }],
          },
        ],
      },
    ],
    values: { title: "Notes", position: { x: 10, y: 20 } },
  };
  expect(controlsQueryResultSchema.parse(result)).toEqual(result);
});

test.each([
  { type: "number", defaultValue: "two" },
  { type: "selection", defaultValue: "new", options: ["new"] },
  { type: "property", value: "React nodes belong to the UI API" },
  { type: "fileUpload", defaultValue: [] },
  { type: "boolean", defaultValue: true, readOnlly: true },
])("rejects invalid controls at their field path: %j", (field) => {
  const result = controlsQueryResultSchema.safeParse({
    groups: [{ id: "details", title: "Details", params: [{ id: "value", name: "Value", ...field }] }],
  });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues[0]?.path.slice(0, 4)).toEqual(["groups", 0, "params", 0]);
});

test("native harness controls preserve an unselected picker before a harness is chosen", () => {
  const result = {
    params: [{ id: "harness", name: "Harness", type: "harness" as const, defaultValue: { harnessId: "" } }],
    values: { harness: { harnessId: "" } },
  };
  expect(controlsQueryResultSchema.parse(result)).toEqual(result);
});

test("controls can bind a declared action to a returned group and its saved values", () => {
  const result = {
    actionBindings: [{ id: "edit", groupId: "service", params: { name: "Mail", revision: "v1" } }, { id: "add" }],
  };
  expect(controlsQueryResultSchema.parse(result)).toEqual(result);
});

test("an action may be bound once per group to avoid ambiguous command arguments", () => {
  const edit = { id: "edit", groupId: "a", params: { id: 1 } };
  expect(controlsQueryResultSchema.safeParse({ actionBindings: [edit, { ...edit, params: { id: 2 } }] }).success).toBe(
    false,
  );
  expect(controlsQueryResultSchema.safeParse({ actionBindings: [edit, { ...edit, groupId: "b" }] }).success).toBe(true);
});
