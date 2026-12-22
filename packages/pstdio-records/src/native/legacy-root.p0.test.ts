import { expect, test } from "bun:test";
import * as Y from "yjs";
import { mergeText } from "../core/text";
import { nativeHash } from "./binding";
import { validateNativeFrame, validateNativeFrameAsync } from "./frame";
import {
  encodeNativeState,
  nativeGraphCovers,
  nativeStateBytes,
  normalizeNativeGraph,
  normalizeNativeGraphAsync,
} from "./graph";

import { NativeGraphViews } from "./graph-views";

const history = (value: string) => {
  const doc = new Y.Doc();
  try {
    doc.clientID = 17;
    doc.getMap("text-genesis-context").set("identity", "b".repeat(64));
    doc.getText("content").insert(0, value);
    const original = Y.encodeStateAsUpdate(doc);
    doc.getMap("text-seeds").set(nativeHash(original), Buffer.from(original).toString("base64"));
    return encodeNativeState(doc);
  } finally {
    doc.destroy();
  }
};
const writer = 2 ** 44 + 17;
const update = (basis: string, edit: (doc: Y.Doc) => void) => {
  const doc = new Y.Doc({ gc: false });
  try {
    Y.applyUpdate(doc, nativeStateBytes(basis));
    doc.clientID = writer;
    const vector = Y.encodeStateVector(doc);
    edit(doc);
    return Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64");
  } finally {
    doc.destroy();
  }
};
const writers = new Set([writer]);
const signal = new AbortController().signal;
for (const value of ["", "prior"])
  test(`imported editor accepts only the admitted writer on the original text root for ${JSON.stringify(value)}`, async () => {
    const basis = history(value);
    const frame = update(basis, (d) => d.getText("content").insert(value.length, "!"));
    const next = validateNativeFrame(basis, frame, writers);
    expect(await validateNativeFrameAsync(basis, frame, writers, signal)).toBe(next);
    expect(mergeText([next]).text).toBe(`${value}!`);
    expect(nativeGraphCovers(next, basis)).toBe(true);
    expect(normalizeNativeGraph(next).digest).toBe((await normalizeNativeGraphAsync(next, signal)).digest);
    expect(() => validateNativeFrame(basis, frame, new Set())).toThrow();
    for (const edit of [
      (d: Y.Doc) => d.getText("t").insert(0, "other"),
      (d: Y.Doc) => d.getMap("text-seeds").clear(),
      (d: Y.Doc) => d.getMap("text-genesis-context").set("identity", "replaced"),
      (d: Y.Doc) => d.getMap("unrelated").set("x", "y"),
    ]) {
      const raw = update(basis, edit);
      expect(() => validateNativeFrame(basis, raw, writers)).toThrow();
      await expect(validateNativeFrameAsync(basis, raw, writers, signal)).rejects.toThrow();
    }
  });

test("coverage distinguishes a converted graph from the same writer's unrelated Records text", async () => {
  const basis = history("");
  const other = new Y.Doc();
  try {
    other.clientID = writer;
    other.getText("t").insert(0, "!");
    const fresh = encodeNativeState(other);
    const converted = validateNativeFrame(
      basis,
      update(basis, (d) => d.getText("content").insert(0, "!")),
      writers,
    );
    expect(nativeGraphCovers(converted, fresh)).toBe(false);
    expect(await new NativeGraphViews(signal).covers(converted, fresh)).toBe(false);
    expect(nativeGraphCovers(fresh, converted)).toBe(false);
    expect(nativeGraphCovers(converted, history("other"))).toBe(false);
  } finally {
    other.destroy();
  }
});

test("a corrupt seed is refused before a converted document is edited", async () => {
  const doc = new Y.Doc();
  try {
    doc.getMap("text-seeds").set("0".repeat(64), "AQID");
    const state = encodeNativeState(doc);
    expect(() => normalizeNativeGraph(state)).toThrow("Invalid released text history");
    await expect(normalizeNativeGraphAsync(state, signal)).rejects.toThrow("Invalid released text history");
  } finally {
    doc.destroy();
  }
});
