import { expect, test } from "bun:test";
import { applyCanonical, emptyRecord } from "./merge";
import { diff, flatten } from "./paths";

const asset = (sha256: string) => ({ sha256: sha256.repeat(64), byteLength: 3, mediaType: "text/plain" });
test("immutable asset identities remain complete leaves while ordinary maps merge by field", () => {
  const before = { file: { $asset: asset("a") }, metadata: { title: "Old", priority: 1 } };
  const after = { file: { $asset: asset("b") }, metadata: { title: "New", priority: 1 } };
  expect(flatten(before)).toEqual({ "/file/$asset": asset("a"), "/metadata/title": "Old", "/metadata/priority": 1 });
  expect(diff(before, after)).toEqual({ set: { "/file/$asset": asset("b"), "/metadata/title": "New" }, unset: [] });
  const initial = applyCanonical(
    emptyRecord("item", "example/item"),
    { id: "item", kind: "example/item", set: flatten(before) },
    { id: "initial", device: "a", base: 0, at: 0, changes: [] },
    1,
  ).state;
  const next = applyCanonical(
    initial,
    { id: "item", kind: "example/item", set: diff(before, after).set },
    { id: "next", device: "b", base: 1, at: 1, changes: [] },
    2,
  ).state;
  expect(next?.val).toEqual(after);
});
