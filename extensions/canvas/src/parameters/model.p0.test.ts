import { expect, test } from "bun:test";
import { editableValues, nextPlaybackTime, readParameters, shownVersion } from "./model";

test("only advertised primitive controls enter the Parameters menu", () => {
  expect(
    readParameters({
      controls: { amount: { type: "number", min: 0, max: 1 }, unsupported: { type: "function" } },
      values: { amount: 0.5, callback: () => {} },
    }),
  ).toMatchObject({ controls: { amount: { type: "number", min: 0, max: 1 } }, values: { amount: 0.5 } });
  expect(readParameters(undefined)).toEqual({ controls: {}, values: {} });
});

test("a saved version only sets the frame's editable values", () => {
  const parameters = readParameters({
    controls: { amount: { type: "number", min: 0, max: 1 } },
    values: { amount: 0.5 },
  });
  expect(editableValues(parameters, { amount: 1, other: "x" })).toEqual({ amount: 1 });
});
test("playback uses the selected range, wraps only when looping, and clamps its end", () => {
  expect(nextPlaybackTime(3.9, 0.3, 2, 4, true)).toBeCloseTo(2.2);
  expect(nextPlaybackTime(3.9, 0.3, 2, 4, false)).toBe(4);
  expect(nextPlaybackTime(0, 0.2, 2, 4, false)).toBe(2.2);
});

test("a frame shows this view's latest choice, then this device's choice, then the authored version", () => {
  const files = ["default.json", "night.json", "dawn.json"];
  expect(shownVersion(files, "default.json", "night.json", "dawn.json")).toBe("night.json");
  expect(shownVersion(files, "default.json", undefined, "dawn.json")).toBe("dawn.json");
  // A deleted or unreadable choice falls back to the authored version.
  expect(shownVersion(files, "default.json", "gone.json", 42)).toBe("default.json");
});
