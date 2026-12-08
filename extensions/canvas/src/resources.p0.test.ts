import { expect, test } from "bun:test";
import { canvasResources } from "./resources";
import { testContext, testManifest } from "./test-build";

test("global resource search finds a canvas by its title, frames and file path", async () => {
  const { ctx } = await testContext();
  const search = (query: string) => canvasResources.query(ctx, { query, limit: 10 } as never);
  const result = await search("create folder");
  expect(result.items.map((item) => item.label)).toEqual(["Create folder"]);
  expect(result.items[0]!.target).toMatchObject({ kind: "page", resource: { type: "canvas" } });
  expect((await search("typography")).items.map((item) => item.label)).toEqual(["Foundations"]);
  expect((await search("folder-picker.canvas")).items.map((item) => item.id)).toEqual(["src/folder-picker.canvas.tsx"]);
});

test("global resource search finds a moved canvas by its current source path and returns its stable ID", async () => {
  const manifest = testManifest();
  const id = "src/folder-picker.canvas.tsx";
  const source = "src/overlays/folder-picker.canvas.tsx";
  Object.assign(manifest.canvases[1], { source });
  const { ctx } = await testContext(manifest);
  const result = await canvasResources.query(ctx, { query: source, limit: 10 } as never);

  expect(result.items).toMatchObject([{ id, target: { kind: "page", resource: { id } } }]);
});
