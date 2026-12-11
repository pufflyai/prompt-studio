import { expect, test } from "bun:test";
import { parameterCommands } from "../parameters/commands";
import { testContext, testManifest } from "../test-build";
import { shaderCommands } from "./commands";

test.each(["soft", "-draft"])("the Compare frame lists shader version %s until it is deleted", async (alternate) => {
  const manifest = testManifest();
  const canvas = "design/shaders/section-hatch/shader.canvas.tsx";
  manifest.canvases[0].id = canvas;
  Object.assign(manifest.canvases[0].frames[0], {
    exportName: "Compare",
    save: { file: "default.json", key: "values" },
  });
  const { ctx } = await testContext(manifest);
  await ctx.projectFiles!.writeText(
    "design/shaders/catalog.json",
    JSON.stringify([
      {
        id: "section-hatch",
        title: "Hatch",
        description: "Test surface",
        groups: [{ fields: [{ id: "spacing", min: 2, max: 32, step: 1, defaultValue: 8 }] }],
      },
    ]),
  );
  const target = { canvas, frame: "Compare" };
  for (const [file, spacing] of [
    ["default", 8],
    [alternate, 12],
  ] as const)
    await ctx.projectFiles!.writeText(
      `design/shaders/section-hatch/${file}.json`,
      JSON.stringify({ name: file, values: { spacing } }),
    );
  const listed = async () =>
    (await parameterCommands["parameters.versions"].run(ctx, target)).versions.map((version) => version.file).sort();
  expect(await listed()).toEqual([`${alternate}.json`, "default.json"].sort());
  await shaderCommands["version.delete"].run(ctx, { shader: "section-hatch", version: alternate });
  expect(await listed()).toEqual(["default.json"]);
  expect((await parameterCommands["parameters.versions"].run(ctx, target)).file).toBe("default.json");
});
