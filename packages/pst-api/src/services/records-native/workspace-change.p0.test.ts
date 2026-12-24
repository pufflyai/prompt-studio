import { expect, test } from "bun:test";
import { outsideTextEdits } from "./workspace-change";

test("apply outside changes at UTF-16 offsets after a disjoint local insertion", () => {
  const base = "\ufeff---\r\nα🧠\r\n---\r\nbody";
  const local = base.replace("body", "🦊 body");
  expect(outsideTextEdits(base, local, `${base} OUTSIDE`)).toEqual([
    { kind: "text.insert", index: local.length, text: " OUTSIDE" },
  ]);
});

test("a replacement before the local change keeps whole Unicode code points", () => {
  expect(outsideTextEdits("a😀 hello", "a😀 hello!", "a🙃 hello")).toEqual([
    { kind: "text.delete", index: 1, count: 2 },
    { kind: "text.insert", index: 1, text: "🙃" },
  ]);
});

test("reject ambiguous, touching and overlapping changes", () => {
  for (const [local, outside] of [
    ["aXbc", "aYbc"],
    ["ac", "abYc"],
    ["abc", "abc!"],
    ["new", "other"],
    ["ab", "abc"],
  ]) {
    expect(outsideTextEdits("abc", local, outside)).toBeUndefined();
  }
});
