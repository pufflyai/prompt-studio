import { expect, test } from "bun:test";
import { previewAssets } from "./preview-assets";

test("a sandboxed view keeps a real module base and a single scoped path for relative files", async () => {
  const origin = "https://preview.example";
  const capability = "a".repeat(43);
  const scope = `/.pc/frames/${"b".repeat(43)}/`;
  const base = `${origin}/v1/extensions/webviews/${capability}/installed/view/`;
  const assets = {
    runtimeUrl: `${base}runtime?h=r`,
    moduleUrl: `${base}assets/module.js?h=r`,
    styles: [`${base}stylesheet?h=r`],
  };
  const issue = async (path: string, init: RequestInit) => {
    expect(path).toBe(`/.pc/frames/${capability}`);
    expect(init.method).toBe("POST");
    return Response.json({ path: scope }, { status: 201 });
  };
  const frame = await previewAssets(assets, origin, issue);
  const view = `${origin + scope}installed/view/`;
  expect(frame.runtimeUrl).toBe(`${view}runtime?h=r`);
  expect(frame.styles).toEqual([`${view}stylesheet?h=r`]);
  expect(new URL("./assets/module.js?h=r", frame.runtimeUrl).href).toBe(frame.moduleUrl);
  expect(new URL("./chunk.js", frame.moduleUrl).href).toBe(`${view}assets/chunk.js`);
  expect(new URL("./art.jpg", frame.moduleUrl).href).toBe(`${view}assets/art.jpg`);
  await expect(
    previewAssets({ ...assets, moduleUrl: "https://elsewhere.test/module.js" }, origin, issue),
  ).rejects.toThrow();
  await expect(
    previewAssets(assets, origin, async () => Response.json({ path: "//elsewhere.test/" }, { status: 201 })),
  ).rejects.toThrow();
});
