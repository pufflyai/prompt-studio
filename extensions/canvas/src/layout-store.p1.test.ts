import { expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import type { CanvasDefinition } from "./canvas-model";
import { canvasDevices } from "./canvas-storage.fixture";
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
  const pair = canvasDevices();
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
    const record = await storage.records.get(projectRecordId(storage.records.projectId, "layout:canvas"));
    expect(record?.value).toMatchObject({
      version: 1,
      "position:first/frame": { x: 100, y: 10 },
      "position:second~frame": { x: 200, y: 20 },
    });
    expect(record?.kind).toBe("layout");
  }
});

test("existing shared layouts move once to ordinary fields without losing untouched positions", async () => {
  const {
    devices: [storage],
  } = canvasDevices();
  const id = projectRecordId(storage.records.projectId, "layout:canvas");
  await storage.records.commit({
    operationId: "old",
    edits: [
      {
        kind: "layout",
        id,
        replace: { $legacyMap: { version: 1, "position:second~frame": { x: 20, y: 30 } } },
      },
    ],
  });
  await loadLayout(storage, canvas);
  expect((await storage.records.get(id))?.value).toMatchObject({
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
  } = canvasDevices();
  const id = projectRecordId(storage.records.projectId, "layout:canvas");
  await storage.records.commit({
    operationId: "ordinary-layout",
    edits: [{ kind: "layout", id, replace: { version: 1, positions: { "second~frame": { x: 1, y: 2 } } } }],
  });
  await storage.records.commit({
    operationId: "newer-shared-layout",
    edits: [
      {
        kind: "layout",
        id,
        set: { "/$legacyMap": { version: 1, "position:second~frame": { x: 200, y: 300 } } },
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
  } = canvasDevices();
  const id = projectRecordId(storage.records.projectId, "layout:canvas");
  await storage.records.commit({
    operationId: "camera-and-themes",
    edits: [
      {
        kind: "layout",
        id,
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
  const before = await storage.records.get(id);
  await saveLayout(storage, canvas, { camera: { x: 1, y: 1, zoom: 1 }, themes: { "first/frame": "dracula" } });
  expect((await storage.records.get(id))?.rev).toBe(before?.rev);
});

test("the old migration marker protects newer frame positions from a leftover shared map", async () => {
  const {
    devices: [storage],
  } = canvasDevices();
  const id = projectRecordId(storage.records.projectId, "layout:canvas");
  await storage.records.commit({
    operationId: "already-migrated",
    edits: [
      {
        id,
        kind: "layout",
        replace: {
          version: 1,
          "position:first/frame": { x: 300, y: 400 },
          $legacyMap: { version: 1, "position:first/frame": { x: 10, y: 15 } },
        },
      },
    ],
  });
  await storage.records.migrate(1, async () => {});
  expect((await loadLayout(storage, canvas)).positions["first/frame"]).toEqual({ x: 300, y: 400 });
  expect((await storage.records.get(id))?.value).not.toHaveProperty("$legacyMap");
});

test("promoting the second page of shared layouts survives an interrupted first pass", async () => {
  const {
    devices: [storage],
  } = canvasDevices();
  const records = storage.records;
  const id = (i: number) => projectRecordId(records.projectId, `layout:page-${i}`);
  const edits = Array.from({ length: 105 }, (_, i) => ({
    id: id(i),
    kind: "layout",
    replace: { $legacyMap: { version: 1, "position:first/frame": { x: i, y: 20 } } },
  }));
  await records.commit({ operationId: "many", edits });
  const commit = records.commit.bind(records);
  let calls = 0;
  records.commit = async (data) => {
    if (++calls === 3) throw new Error("interrupted");
    return commit(data);
  };
  await expect(loadLayout(storage, canvas)).rejects.toThrow("interrupted");
  records.commit = commit;
  await loadLayout(storage, canvas);
  for (let i = 0; i < 105; i++) {
    const row = await records.get(id(i));
    expect(row?.value).toEqual({ version: 1, "position:first/frame": { x: i, y: 20 } });
  }
});

test("a layout arriving after migration retains the untouched frame on the first move", async () => {
  const {
    devices: [storage],
  } = canvasDevices();
  await loadLayout(storage, canvas);
  const id = projectRecordId(storage.records.projectId, "layout:canvas");
  await storage.records.commit({
    operationId: "late",
    edits: [{ id, kind: "layout", replace: { $legacyMap: { version: 1, "position:second~frame": { x: 10, y: 15 } } } }],
  });
  await saveLayout(storage, canvas, { positions: { "first/frame": { x: 1, y: 2 } } });
  expect((await loadLayout(storage, canvas)).positions).toEqual({
    "first/frame": { x: 1, y: 2 },
    "second~frame": { x: 10, y: 15 },
  });
});
