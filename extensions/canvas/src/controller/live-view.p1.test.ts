import { expect, test } from "bun:test";
import { readLayout } from "../layout";
import { createCanvasRuntime } from "./runtime";

test("a fresh view leaves room above the first move handle without shifting saved cameras", () => {
  expect(readLayout(null, []).camera.y).toBeGreaterThanOrEqual(40);
  const camera = { x: 15, y: 12, zoom: 2 };
  expect(readLayout({ version: 1, camera }, []).camera).toEqual(camera);
});

test("following and interrupted frame drags never reach the saved layout", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const item = {
      id: "card",
      name: "Card",
      width: 240,
      height: 180,
      position: { x: 1, y: 2 },
      preview: { source: "card.canvas.tsx", exportName: "Example", viewportHeight: 480, revision: "1" },
    };
    const changes: unknown[] = [];
    const runtime = createCanvasRuntime(
      { id: "board", name: "Board", group: "", items: [item] },
      readLayout(null, [item]),
      (c) => changes.push(c),
    );
    runtime.register(item.id, {
      offsetWidth: item.width,
      offsetHeight: item.height,
      querySelector: () => null,
    } as unknown as HTMLElement);
    runtime.measure();
    runtime.board.previewCamera({ zoom: 2, x: 30, y: 20 });
    runtime.beginDrag(item.id);
    runtime.dragBy({ x: 10, y: 15 });
    runtime.flush();
    expect(runtime.get().positions.card).toEqual({ x: 1, y: 2 });
    expect(runtime.board.read().drag).toEqual({ id: "card", x: 11, y: 17 });
    expect(runtime.board.bounds(item.id)).toEqual({ x: 11, y: 17, width: 240, height: 180 });
    runtime.board.cancelDrag();
    expect(runtime.board.bounds(item.id)).toEqual({ x: 1, y: 2, width: 240, height: 180 });
    runtime.endDrag();
    expect(runtime.board.read().drag).toBeUndefined();
    expect(changes).toEqual([]);
    runtime.beginDrag(item.id);
    runtime.dragBy({ x: 25, y: 10 });
    runtime.endDrag();
    expect(changes).toEqual([{ positions: { card: { x: 26, y: 12 } } }]);
    runtime.beginDrag(item.id);
    runtime.replace({ ...runtime.get(), positions: { card: { x: 50, y: 60 } } });
    runtime.endDrag();
    expect(runtime.get().positions.card).toEqual({ x: 50, y: 60 });
    expect(changes).toHaveLength(1);
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});
