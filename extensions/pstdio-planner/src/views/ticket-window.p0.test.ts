import { expect, test } from "bun:test";
import { nextWindow, restartWindow } from "./ticket-window";

test("a concurrent edit replays all loaded windows before checking the selected row", () => {
  const first = { limit: 50, offset: 0, fields: ["title"], search: "" };
  const second = nextWindow("q", [], first, 50, { cursor: "a", revision: "old" })!;
  const third = nextWindow("q", second.previous, { ...first, offset: 50 }, 50, { cursor: "b", revision: "old" })!;
  const restart = restartWindow(third)!;
  expect(restart).toEqual({ key: "q", offset: 0, restorePages: 3, staleRevision: "old" });
  const replay = nextWindow("q", [], first, 50, { cursor: "c", revision: "new" }, restart.restorePages)!;
  expect(replay.restorePages).toBe(3);
  expect(restartWindow(replay)?.restorePages).toBe(3);
  const last = nextWindow(
    "q",
    replay.previous,
    { ...first, offset: 50, revision: "new", cursor: "c" },
    50,
    { cursor: "d", revision: "new" },
    replay.restorePages,
  )!;
  expect(last.offset).toBe(100);
  expect(last.restorePages).toBeUndefined();
  expect(last.previous?.map((p) => p.cursor)).toEqual([undefined, "c"]);
  expect(nextWindow("q", [], first, 20, { cursor: null, revision: "short" }, restart.restorePages)).toBeUndefined();
  expect(restartWindow({ key: "q", offset: 50, revision: "old" })).toBeUndefined();
});
