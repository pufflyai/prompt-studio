import { expect, test } from "bun:test";
import type { CanvasDefinition } from "./canvas-model";
import type { Layout } from "./layout";
import { createLayoutSource } from "./view-state";

const canvas: CanvasDefinition = {
  id: "src/button.canvas.tsx",
  name: "Button",
  group: "",
  items: ["Primary", "Ghost"].map((id, index) => ({
    id,
    name: id,
    position: { x: index * 100, y: 0 },
    width: 10,
    height: 10,
    preview: { source: "button.canvas.tsx", exportName: id, viewportHeight: 10, revision: "one" },
  })),
};

const fixture = () => {
  const stored = new Map<string, unknown>();
  const preferenceWrites: { name: string; value: unknown; scope: unknown }[] = [];
  const positionWrites: Layout["positions"][] = [];
  let shared: Layout["positions"] = { Primary: { x: 0, y: 0 }, Ghost: { x: 100, y: 0 } };
  const source = createLayoutSource({
    canvas,
    preferences: {
      get: async (name, scope) => {
        expect(scope).toEqual({ scope: "device" });
        return stored.get(name) as never;
      },
      set: async (name, value, scope) => {
        preferenceWrites.push({ name, value, scope });
        stored.set(name, value);
        return { name, value };
      },
    },
    readPositions: async () => ({ positions: shared }),
    writePositions: async (positions) => {
      positionWrites.push(positions);
      shared = { ...shared, ...positions };
    },
  });
  return { source, stored, preferenceWrites, positionWrites };
};

test("panning, zooming and frame themes stay on this device; moving a frame is shared", async () => {
  const { source, preferenceWrites, positionWrites } = fixture();
  await source.read();
  await source.write({ camera: { x: 5, y: 6, zoom: 2 } });
  await source.write({ themes: { Primary: "pstdio-dark" } });
  expect(positionWrites).toEqual([]);
  expect(preferenceWrites).toEqual([
    {
      name: "view:src/button.canvas.tsx",
      value: { camera: { x: 5, y: 6, zoom: 2 }, themes: {} },
      scope: { scope: "device" },
    },
    {
      name: "view:src/button.canvas.tsx",
      value: { camera: { x: 5, y: 6, zoom: 2 }, themes: { Primary: "pstdio-dark" } },
      scope: { scope: "device" },
    },
  ]);
  await source.write({ positions: { Ghost: { x: 300, y: 40 } } });
  expect(positionWrites).toEqual([{ Ghost: { x: 300, y: 40 } }]);
  expect(preferenceWrites).toHaveLength(2);
});

test("a canvas opens with shared positions and this device's camera and themes", async () => {
  const { source, stored } = fixture();
  stored.set("view:src/button.canvas.tsx", {
    camera: { x: 7, y: 8, zoom: 3 },
    themes: { Ghost: "dracula", Missing: "dracula", Primary: 42 },
  });
  expect(await source.read()).toEqual({
    version: 1,
    camera: { x: 7, y: 8, zoom: 3 },
    positions: { Primary: { x: 0, y: 0 }, Ghost: { x: 100, y: 0 } },
    themes: { Ghost: "dracula" },
  });
});
