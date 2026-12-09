import { expect, test } from "bun:test";
import { createMemoryStorageDevices } from "@pstdio/sdk/testing";
import type { CanvasDefinition } from "./canvas-model";
import { loadLayout, saveLayout } from "./layout-store";

const canvas: CanvasDefinition = {
  id: "canvas",
  name: "Canvas",
  group: "",
  items: ["first/frame", "second~frame"].map((id, index) => ({
    id,
    name: id,
    position: { x: index * 10, y: 0 },
    width: 10,
    height: 10,
    preview: { source: "canvas.tsx", exportName: id, viewportHeight: 10, revision: "one" },
  })),
};
test("offline frame movements save ordinary fields and preserve the other frame", async () => {
  const pair = await createMemoryStorageDevices();
  const [first, second] = pair.devices;
  await saveLayout(first, canvas, { camera: { x: 1, y: 2, zoom: 1 } });
  await pair.merge();
  await saveLayout(first, canvas, { positions: { "first/frame": { x: 100, y: 10 } } });
  await saveLayout(second, canvas, { positions: { "second~frame": { x: 200, y: 20 } } });
  await pair.merge();
  for (const storage of pair.devices) {
    expect((await loadLayout(storage, canvas)).positions).toEqual({
      "first/frame": { x: 100, y: 10 },
      "second~frame": { x: 200, y: 20 },
    });
    const record = await storage.records.read(storage.records.id("layout:canvas"));
    expect(record.value).toMatchObject({
      version: 1,
      "position:first/frame": { x: 100, y: 10 },
      "position:second~frame": { x: 200, y: 20 },
    });
    expect(record.shared).toBeNull();
  }
});

test("existing shared layouts move once to ordinary fields without losing untouched positions", async () => {
  const {
    devices: [storage],
  } = await createMemoryStorageDevices();
  const id = storage.records.id("layout:canvas");
  await storage.records.commit({
    operationId: "old",
    edits: [
      {
        recordId: id,
        shared: [
          { kind: "map.set", key: "version", value: 1 },
          { kind: "map.set", key: "position:second~frame", value: { x: 20, y: 30 } },
        ],
      },
    ],
  });
  await loadLayout(storage, canvas);
  expect((await storage.records.read(id)).value).toMatchObject({
    version: 1,
    "position:second~frame": { x: 20, y: 30 },
  });
  await saveLayout(storage, canvas, { positions: { "first/frame": { x: 100, y: 10 } } });
  expect((await loadLayout(storage, canvas)).positions).toEqual({
    "first/frame": { x: 100, y: 10 },
    "second~frame": { x: 20, y: 30 },
  });
});

test("retained shared layout fields take precedence over stale ordinary layout values", async () => {
  const {
    devices: [storage],
  } = await createMemoryStorageDevices();
  const id = storage.records.id("layout:canvas");
  await storage.records.commit({
    operationId: "ordinary-layout",
    edits: [{ recordId: id, replace: { version: 1, positions: { "second~frame": { x: 1, y: 2 } } } }],
  });
  await storage.records.commit({
    operationId: "newer-shared-layout",
    edits: [
      {
        recordId: id,
        shared: [
          { kind: "map.set", key: "version", value: 1 },
          { kind: "map.set", key: "position:second~frame", value: { x: 200, y: 300 } },
        ],
      },
    ],
  });
  expect((await loadLayout(storage, canvas)).positions["second~frame"]).toEqual({ x: 200, y: 300 });
  await saveLayout(storage, canvas, { positions: { "second~frame": { x: 400, y: 500 } } });
  expect((await loadLayout(storage, canvas)).positions["second~frame"]).toEqual({ x: 400, y: 500 });
});

test("layouts saved with a camera and frame themes load and save frame positions only", async () => {
  const {
    devices: [storage],
  } = await createMemoryStorageDevices();
  const id = storage.records.id("layout:canvas");
  await storage.records.commit({
    operationId: "camera-and-themes",
    edits: [
      {
        recordId: id,
        replace: {
          version: 1,
          camera: { x: 5, y: 6, zoom: 2 },
          "theme:first/frame": "pstdio-dark",
          "position:second~frame": { x: 20, y: 30 },
        },
      },
    ],
  });
  expect(await loadLayout(storage, canvas)).toEqual({
    version: 1,
    positions: { "first/frame": { x: 0, y: 0 }, "second~frame": { x: 20, y: 30 } },
  });
  const before = await storage.records.read(id);
  await saveLayout(storage, canvas, { camera: { x: 1, y: 1, zoom: 1 }, themes: { "first/frame": "dracula" } });
  expect((await storage.records.read(id)).revision).toBe(before.revision);
});
