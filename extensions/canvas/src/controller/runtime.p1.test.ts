import { expect, test } from "bun:test";
import { readLayout } from "../layout";
import { createCanvasRuntime } from "./runtime";

const preview = { source: "src/test.canvas.tsx", exportName: "Default", viewportHeight: 960, revision: "1" };

test("fit and explicit reveal include updated tall panel and title bounds", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const item = {
      id: "documentation",
      name: "Documentation",
      width: 640,
      height: 240,
      position: { x: 0, y: 0 },
      preview,
    };
    const runtime = createCanvasRuntime(
      { id: "docs", name: "Docs", group: "", items: [item] },
      readLayout(null, [item]),
      () => {},
    );
    const panel = { offsetWidth: 640, offsetHeight: 4000, style: {}, querySelector: () => null };
    runtime.mount({ clientWidth: 1000, clientHeight: 700 } as HTMLElement, {} as HTMLElement);
    runtime.register(item.id, panel as unknown as HTMLElement);
    runtime.measure();
    runtime.reveal(item.id);
    const first = runtime.get().camera;
    expect(first.y).toBeGreaterThanOrEqual(24);
    expect(first.y + panel.offsetHeight * first.zoom).toBeLessThanOrEqual(676);
    panel.offsetHeight = 8000;
    runtime.measure();
    const second = runtime.get().camera;
    expect(second.zoom).toBeLessThan(first.zoom);
    expect(second.y + panel.offsetHeight * second.zoom).toBeLessThanOrEqual(676);
    runtime.pan({ x: 100, y: 20 });
    const manual = runtime.get().camera;
    panel.offsetHeight = 12000;
    runtime.measure();
    expect(runtime.get().camera).toEqual(manual);
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("fit ignores a loading placeholder and follows the completed content", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const item = { id: "async-doc", name: "Async doc", width: 640, height: 240, position: { x: 0, y: 0 }, preview };
    const runtime = createCanvasRuntime(
      { id: "async", name: "Async", group: "", items: [item] },
      readLayout(null, [item]),
      () => {},
    );
    let loading = true;
    const panel = { offsetWidth: 640, offsetHeight: 40, style: {}, querySelector: () => (loading ? {} : null) };
    runtime.mount({ clientWidth: 1000, clientHeight: 700 } as HTMLElement, {} as HTMLElement);
    runtime.register(item.id, panel as unknown as HTMLElement);
    runtime.measure();
    runtime.fit();
    expect(runtime.get().camera.zoom).toBe(1);
    loading = false;
    panel.offsetHeight = 7000;
    runtime.measure();
    const camera = runtime.get().camera;
    expect(camera.zoom).toBeLessThan(0.1);
    expect(camera.y + panel.offsetHeight * camera.zoom).toBeLessThanOrEqual(676);
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("zoom keeps the same point in a frame under the pointer including its header offset", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const item = { id: "frame", name: "Frame", position: { x: 1280, y: 100 }, width: 1200, height: 960, preview };
    const runtime = createCanvasRuntime(
      { id: "group", name: "Group", group: "", items: [item] },
      readLayout({ version: 1, camera: { x: 20, y: 30, zoom: 0.4 } }, [item]),
      () => {},
    );
    runtime.register(item.id, {
      offsetWidth: 1200,
      offsetHeight: 1028,
      style: {},
      querySelector: (selector: string) => (selector.startsWith("iframe") ? { offsetLeft: 1, offsetTop: 64 } : null),
    } as unknown as HTMLElement);
    runtime.measure();
    const point = { x: 560, y: 400 };
    const anchor = runtime.frameAnchor(item.id, point);
    expect(anchor.x).toBeCloseTo(756.4, 6);
    expect(anchor.y).toBeCloseTo(255.6, 6);
    runtime.zoom(1.35, anchor);
    const after = runtime.frameAnchor(item.id, point);
    expect(after.x).toBeCloseTo(anchor.x, 6);
    expect(after.y).toBeCloseTo(anchor.y, 6);
    runtime.flush();
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("group rows follow measured height while saved manual positions and themes stay independent", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const items = Array.from({ length: 5 }, (_, index) => ({
      id: `frame-${index}`,
      name: `Frame ${index}`,
      width: 1200,
      height: 240,
      position: { x: (index % 4) * 1280, y: Math.floor(index / 4) * 1100 },
      preview,
    }));
    const canvas = { id: "group", name: "Group", group: "", items, layout: "grid" as const };
    const initial = readLayout(null, items);
    const runtime = createCanvasRuntime(canvas, initial, () => {});
    const tall = { offsetWidth: 1200, offsetHeight: 4000, style: {}, querySelector: () => null };
    runtime.register(items[0].id, tall as unknown as HTMLElement);
    runtime.measure();
    expect(runtime.get().positions["frame-4"].y).toBe(4080);
    runtime.replace({ ...readLayout(null, items), themes: { "frame-0": "pstdio-dark" } });
    expect(runtime.get().positions["frame-4"].y).toBe(4080);
    const moved = readLayout(
      { version: 1, positions: { "frame-4": { x: 8000, y: 5000 } }, themes: { "frame-0": "pstdio-dark" } },
      items,
    );
    runtime.replace(moved);
    tall.offsetHeight = 6000;
    runtime.measure();
    expect(runtime.get().positions["frame-4"]).toEqual({ x: 8000, y: 5000 });
    expect(runtime.get().themes["frame-0"]).toBe("pstdio-dark");
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("a layout from elsewhere shows at once and keeps the changes not saved yet", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const items = ["one", "two"].map((id, index) => ({
      id,
      name: id,
      width: 100,
      height: 100,
      position: { x: index * 200, y: 0 },
      preview,
    }));
    const saved: unknown[] = [];
    const runtime = createCanvasRuntime({ id: "c", name: "C", group: "", items }, readLayout(null, items), (change) =>
      saved.push(change),
    );
    runtime.move("one", { x: 5, y: 5 });
    runtime.setTheme("two", "dracula");
    runtime.replace({
      version: 1,
      camera: { x: 7, y: 8, zoom: 3 },
      positions: { one: { x: 0, y: 0 }, two: { x: 300, y: 40 } },
      themes: { one: "pstdio-dark", two: "pstdio-light" },
    });
    expect(runtime.get()).toEqual({
      version: 1,
      camera: { x: 7, y: 8, zoom: 3 },
      positions: { one: { x: 5, y: 5 }, two: { x: 300, y: 40 } },
      themes: { one: "pstdio-dark", two: "dracula" },
    });
    runtime.flush();
    expect(saved).toEqual([{ positions: { one: { x: 5, y: 5 } }, themes: { two: "dracula" } }]);
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("grid rows keep following measured height after this device's camera and themes apply", () => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const items = Array.from({ length: 5 }, (_, index) => ({
      id: `frame-${index}`,
      name: `Frame ${index}`,
      width: 1200,
      height: 240,
      position: { x: (index % 4) * 1280, y: Math.floor(index / 4) * 1100 },
      preview,
    }));
    const canvas = { id: "group", name: "Group", group: "", items, layout: "grid" as const };
    const runtime = createCanvasRuntime(canvas, readLayout(null, items), () => {});
    const tall = { offsetWidth: 1200, offsetHeight: 500, style: {}, querySelector: () => null };
    runtime.register(items[0].id, tall as unknown as HTMLElement);
    runtime.measure();
    expect(runtime.get().positions["frame-4"].y).toBe(580);
    // The device view applies the way the canvas page does: the current layout with this device's camera and themes.
    runtime.replace({ ...runtime.get(), camera: { x: 7, y: 8, zoom: 2 }, themes: { "frame-0": "dracula" } });
    tall.offsetHeight = 4000;
    runtime.measure();
    expect(runtime.get().positions["frame-4"].y).toBe(4080);
    // Shared positions that never saved the frame bring the defaults; the frame stays in its grid row.
    runtime.replace({ ...runtime.get(), positions: readLayout(null, items).positions });
    expect(runtime.get().positions["frame-4"].y).toBe(4080);
    // A theme from elsewhere leaves the camera alone, so a fit keeps following frames that grow.
    runtime.mount({ clientWidth: 1000, clientHeight: 700 } as HTMLElement, {} as HTMLElement);
    runtime.fit();
    const fitted = runtime.get().camera;
    runtime.replace({ ...runtime.get(), themes: { "frame-1": "pstdio-dark" } });
    tall.offsetHeight = 8000;
    runtime.measure();
    expect(runtime.get().camera.zoom).toBeLessThan(fitted.zoom);
    // A position saved elsewhere pins the frame, even when it matches the frame's current grid spot.
    const pinned = runtime.get().positions["frame-4"];
    runtime.replace({ ...runtime.get(), positions: { ...readLayout(null, items).positions, "frame-4": pinned } });
    tall.offsetHeight = 9000;
    runtime.measure();
    expect(runtime.get().positions["frame-4"]).toEqual(pinned);
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});

test("editable frames notify only when parameter availability changes", () => {
  const originalFrame = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const item = { id: "frame", name: "Frame", width: 640, height: 240, position: { x: 0, y: 0 }, preview };
    const runtime = createCanvasRuntime(
      { id: "group", name: "Group", group: "", items: [item] },
      readLayout(null, [item]),
      () => {},
    );
    const seen: boolean[] = [];
    const stop = runtime.editable.subscribe(() => seen.push(runtime.editable.get(item.id)));
    expect(runtime.editable.get(item.id)).toBe(false);
    runtime.editable.set(item.id, false);
    expect(seen).toEqual([]);
    runtime.editable.set(item.id, true);
    expect(seen).toEqual([true]);
    runtime.editable.set(item.id, true);
    expect(seen).toEqual([true]);
    stop();
    runtime.editable.set(item.id, false);
    expect(seen).toEqual([true]);
    runtime.dispose();
    expect(runtime.editable.get(item.id)).toBe(false);
  } finally {
    globalThis.requestAnimationFrame = originalFrame;
    globalThis.cancelAnimationFrame = originalCancel;
  }
});
