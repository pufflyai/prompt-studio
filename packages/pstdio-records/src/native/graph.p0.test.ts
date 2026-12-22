import { expect, test } from "bun:test";
import * as Y from "yjs";
import { mergeText, textEdit } from "../core/text";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore } from "../store/store";
import { createFrameReplay, validateNativeFrame } from "./frame";
import {
  encodeNativeState,
  nativeGraphCovers,
  nativeStateBytes,
  normalizeNativeGraph,
  withNativeDocument,
} from "./graph";

const branch = (basis: string, client: number, edit: (text: Y.Text) => void) =>
  withNativeDocument(basis, (document) => {
    document.clientID = client;
    edit(document.getText("t"));
    return encodeNativeState(document);
  });
const delta = (basis: string, next: string) =>
  withNativeDocument(next, (document) =>
    Buffer.from(Y.encodeStateAsUpdate(document, Y.encodeStateVectorFromUpdate(nativeStateBytes(basis)))).toString(
      "base64",
    ),
  );

test("native graph coverage follows actual Core merge and canonical application", () => {
  const schema = { "example/item": { text: ["/body"] } };
  const store = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device: "author", schema });
  replica.orderer = new LocalOrderer();
  try {
    const initial = mergeText([textEdit(undefined, "abc", 1)]).state;
    const left = branch(initial, 2, (text) => text.insert(1, "X"));
    const right = branch(initial, 3, (text) => text.insert(3, "Y"));
    replica.save([{ id: "item", kind: "example/item", text: { "/body": initial } }]);
    replica.save([{ id: "item", kind: "example/item", text: { "/body": left } }]);
    replica.save([{ id: "item", kind: "example/item", text: { "/body": right } }]);
    const actual = store.get("item")!.texts!["/body"]!;
    expect(store.get("item")!.val.body).toBe("aXbcY");
    expect(nativeGraphCovers(actual, initial)).toBe(true);
    expect(nativeGraphCovers(actual, left)).toBe(true);
    expect(nativeGraphCovers(actual, right)).toBe(true);
    expect(nativeGraphCovers(left, right)).toBe(false);
  } finally {
    store.close();
  }
});

test("native coverage preserves deletion intent and normalizes Core deleted-content GC", () => {
  const initial = mergeText([textEdit(undefined, "abc", 1)]).state;
  const deleted = branch(initial, 2, (text) => text.delete(1, 1));
  const gc = mergeText([deleted]).state;
  expect(Y.encodeStateVectorFromUpdate(nativeStateBytes(initial))).toEqual(
    Y.encodeStateVectorFromUpdate(nativeStateBytes(deleted)),
  );
  expect(normalizeNativeGraph(deleted).deletions).toEqual([[1, 1, 1]]);
  expect(normalizeNativeGraph(gc).digest).toBe(normalizeNativeGraph(deleted).digest);
  expect(nativeGraphCovers(initial, deleted)).toBe(false);
  expect(nativeGraphCovers(gc, initial)).toBe(true);
  expect(nativeGraphCovers(gc, deleted)).toBe(true);
});

test("same text from independent identities does not prove native coverage", () => {
  const first = mergeText([textEdit(undefined, "same", 11)]).state;
  const second = mergeText([textEdit(undefined, "same", 12)]).state;
  expect(nativeGraphCovers(first, second)).toBe(false);
  expect(nativeGraphCovers(second, first)).toBe(false);
});

test("ordinary native writer deltas and merged UTF16 edits preserve their basis", () => {
  const basis = mergeText([textEdit(undefined, "a😀b", 1)]).state;
  const next = branch(basis, 2, (text) => {
    text.insert(3, "Z");
    text.delete(1, 1);
  });
  const frame = delta(basis, next);
  const completed = validateNativeFrame(basis, frame, new Set([2]));
  expect(normalizeNativeGraph(completed).digest).toBe(normalizeNativeGraph(next).digest);
  expect(nativeGraphCovers(completed, basis)).toBe(true);
  expect(() => validateNativeFrame(basis, frame, new Set([3]))).toThrow(/writer/i);
});

test("ordinary merged native frames may omit a known basis range through Y.Skip", () => {
  const document = new Y.Doc({ gc: false });
  document.clientID = 9007199254740990;
  try {
    const text = document.getText("t");
    text.insert(0, "a");
    const first = Y.encodeStateAsUpdate(document);
    text.insert(1, "b");
    const basis = encodeNativeState(document);
    const before = Y.encodeStateVector(document);
    text.insert(2, "c");
    const frame = Y.mergeUpdates([first, Y.encodeStateAsUpdate(document, before)]);
    expect(Y.decodeUpdate(frame).structs.some((struct) => struct instanceof Y.Skip)).toBe(true);
    const encoded = Buffer.from(frame).toString("base64");
    const expected = mergeText([basis, encoded]).state;
    const completed = validateNativeFrame(basis, encoded, new Set([document.clientID]));
    expect(withNativeDocument(completed, (value) => value.getText("t").toString())).toBe("abc");
    expect(normalizeNativeGraph(completed).digest).toBe(normalizeNativeGraph(expected).digest);
  } finally {
    document.destroy();
  }
});

test("ordered replay checks conflicting claims even after an identical frame has settled", () => {
  const basis = mergeText([textEdit(undefined, "abc", 11)]).state;
  const good = textEdit(basis, "abcX", 12);
  const conflict = textEdit(basis, "abcY", 12);
  const accepted = mergeText([basis, good]).state;
  const replay = createFrameReplay(new Set([12]));
  expect(replay(accepted, good)).toBe(accepted);
  expect(replay(accepted, good)).toBe(accepted);
  expect(() => replay(accepted, conflict)).toThrow();
  const next = delta(
    accepted,
    branch(accepted, 12, (text) => text.insert(4, "Z")),
  );
  expect(mergeText([replay(accepted, next)]).text).toBe("abcXZ");
});
