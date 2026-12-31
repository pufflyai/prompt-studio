import { expect, test } from "bun:test";
import { installedHighlights } from "./highlights";

test("independent releases keep their versions, repeated installations and shared changes appear once", () => {
  const notes = {
    extensionId: "publisher.notes",
    displayName: "Notes",
    version: "0.3.0",
    releaseHighlight: { summary: "Pin a note", date: "2026-04-04" },
  };
  const planner = {
    extensionId: "publisher.planner",
    displayName: "Planner",
    version: "1.2.1",
    releaseHighlight: { summary: "Drag tickets", date: "2026-05-01" },
  };
  const entries = installedHighlights([
    notes,
    planner,
    notes,
    { ...notes, extensionId: "other.tool" },
    { ...planner, releaseHighlight: undefined },
  ]);
  expect(entries.map((entry) => [entry.name, entry.version])).toEqual([
    ["Planner", "1.2.1"],
    ["Notes", "0.3.0"],
  ]);
});

test("a change already described in core or Home does not repeat in the extension list", () => {
  const extension = {
    extensionId: "publisher.notes",
    displayName: "Notes",
    version: "0.3.0",
    releaseHighlight: { summary: "Shared shortcuts" },
  };
  expect(installedHighlights([extension], ["Shared shortcuts"])).toEqual([]);
});
