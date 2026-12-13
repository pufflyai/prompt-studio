import { expect, test } from "bun:test";
import { mergeText, textEdit } from "../core/text";
import { encodeNativeState, normalizeNativeGraph, withNativeDocument } from "./graph";

test("native graph identity has one version across ordinary retained and Core-GC text", () => {
  const initial = mergeText([textEdit(undefined, "a😀bc", 41)]).state;
  const retained = withNativeDocument(initial, (document) => {
    document.clientID = 42;
    const text = document.getText("t");
    text.insert(3, "X");
    text.delete(1, 1);
    return encodeNativeState(document);
  });
  const canonical = mergeText([retained]).state;
  const first = normalizeNativeGraph(retained);
  const second = normalizeNativeGraph(canonical);
  expect(first).toMatchObject({ normalization: "t-spans-v2" });
  expect(second).toMatchObject({ normalization: "t-spans-v2", digest: first.digest });
  expect(first.deletions).toEqual([[41, 1, 1]]);
  expect(withNativeDocument(canonical, (document) => document.getText("t").toString())).toBe("a�Xbc");
  expect(normalizeNativeGraph(withNativeDocument(undefined, encodeNativeState))).toMatchObject({
    normalization: "t-spans-v2",
    insertions: [],
    deletions: [],
  });
});
