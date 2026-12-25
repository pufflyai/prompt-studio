import { expect, test } from "bun:test";
import { join } from "node:path";

test("the API bundle cannot load the former database driver, worker or assets", async () => {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dirname, "app.ts")],
    target: "bun",
    external: ["playwright-core", "chromium-bidi/*"],
    metafile: true,
  });
  expect(result.success).toBe(true);
  const paths = Object.keys(result.metafile!.inputs).map((path) => path.replaceAll("\\", "/"));
  expect(paths.some((path) => path.endsWith("db/connection.sqlite.ts"))).toBe(true);
  expect(
    paths.filter((path) =>
      /@electric-sql\/pglite|\/database-worker\/|connection\.pglite|pglite\.(wasm|data)|schemas\.pg\.ts/.test(path),
    ),
  ).toEqual([]);
});
