import { expect, test } from "bun:test";
import { mergeText, textEdit } from "../core/text";
import * as frame from "./frame";
import { encodeNativeState, normalizeNativeGraph, withNativeDocument } from "./graph";

const work = frame as typeof frame & {
  validateNativeFrameAsync(
    basis: string,
    update: string,
    declaredWriters: ReadonlySet<number>,
    signal: AbortSignal,
  ): Promise<string>;
};

test("owned asynchronous frame validation preserves ordinary official UTF16 cuts and writer declarations", async () => {
  const basis = mergeText([textEdit(undefined, "a😀b", 41)]).state;
  const next = withNativeDocument(basis, (document) => {
    document.clientID = 42;
    document.getText("t").insert(3, "X");
    document.getText("t").delete(1, 1);
    return encodeNativeState(document);
  });
  const signal = new AbortController().signal;
  const actual = await work.validateNativeFrameAsync(basis, next, new Set([42]), signal);
  expect(normalizeNativeGraph(actual).digest).toBe(normalizeNativeGraph(next).digest);
  await expect(work.validateNativeFrameAsync(basis, next, new Set([43]), signal)).rejects.toThrow(/writer/i);
});
