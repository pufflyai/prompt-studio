import { expect, test } from "bun:test";
import { bumpedExtensions, pendingExtensions } from "./extension-rollout";

const targets = [
  { id: "pstdio.agent-quotas", dir: "extensions/quotas", name: "agent-quotas", version: "0.4.0" },
  { id: "pstdio.notes", dir: "extensions/notes", name: "notes", version: "2.0.0" },
];

test("mixed changesets only version eligible extensions with a release", () => {
  expect(
    pendingExtensions(targets, [
      { name: "pstdio", type: "minor" },
      { name: "agent-quotas", type: "minor" },
      { name: "notes", type: "none" },
    ]),
  ).toEqual(["pstdio.agent-quotas"]);
  expect(pendingExtensions(targets, [])).toEqual([]);
});

test("publish only stable version increases, including the first bump after scaffolding", () => {
  expect(bumpedExtensions(targets, () => "0.0.0")).toEqual(["pstdio.agent-quotas", "pstdio.notes"]);
  expect(bumpedExtensions(targets, (dir) => (dir.endsWith("notes") ? "2.0.0" : "0.3.4"))).toEqual([
    "pstdio.agent-quotas",
  ]);
  expect(bumpedExtensions(targets, () => "3.0.0")).toEqual([]);
  expect(bumpedExtensions(targets, () => undefined)).toEqual([]);
  expect(bumpedExtensions([{ ...targets[0]!, version: "0.4.0-beta.1" }], () => "0.3.4")).toEqual([]);
});
