import { expect, test } from "bun:test";
import type { WebviewPaintSnapshot } from "../contract";
import { createFramePaintOwner } from "./use-frame-paint";

test("a queued old capture cannot populate a new resource while the frame stays connected", () => {
  const owner = createFramePaintOwner();
  const accepted: string[] = [];
  const receive = (snapshot: WebviewPaintSnapshot) => accepted.push(snapshot.generation);
  owner.update("project/account/resource-a", receive);
  const old = owner.generation();
  owner.update("project/account/resource-b", receive);
  owner.receive({ generation: old } as WebviewPaintSnapshot);
  expect(accepted).toEqual([]);
  const next = owner.generation();
  owner.receive({ generation: next } as WebviewPaintSnapshot);
  expect(accepted).toEqual([next]);
});
