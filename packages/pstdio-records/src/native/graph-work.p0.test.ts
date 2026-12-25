import { expect, test } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { mergeText, textEdit } from "../core/text";
import * as graph from "./graph";

const work = graph as typeof graph & {
  normalizeNativeGraphAsync(state: string, signal: AbortSignal): Promise<ReturnType<typeof graph.normalizeNativeGraph>>;
};

test("owned graph preparation preserves the normal form and joins ordinary cooperative cancellation", async () => {
  const initial = mergeText([textEdit(undefined, "a😀b", 41)]).state;
  const state = graph.withNativeDocument(initial, (document) => {
    document.clientID = 42;
    document.getText("t").insert(3, "X");
    document.getText("t").delete(1, 1);
    return graph.encodeNativeState(document);
  });
  const expected = graph.normalizeNativeGraph(state);
  const prepared = await work.normalizeNativeGraphAsync(state, new AbortController().signal);
  expect(prepared).toMatchObject({ normalization: expected.normalization, digest: expected.digest });
  expect(prepared.deletions).toEqual(expected.deletions);
  const controller = new AbortController();
  const reason = new Error("ordinary cancelled graph preparation");
  const aborting = setImmediate().then(() => controller.abort(reason));
  try {
    await expect(work.normalizeNativeGraphAsync(state, controller.signal)).rejects.toBe(reason);
  } finally {
    await aborting;
  }
});
