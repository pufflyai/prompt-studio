import { rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { entries, external } from "./build-entries";

const source = join(import.meta.dir, "src");
const dist = join(import.meta.dir, "dist");

await rm(dist, { recursive: true, force: true });
await Bun.build({
  entrypoints: [
    ...[...entries, "styles.css", "base.css", "fonts.css"].map((name) => join(source, name)),
    join(import.meta.dir, "examples/gallery/gallery-theme.ts"),
  ],
  naming: { entry: "[name].[ext]" },
  external,
  root: import.meta.dir,
  outdir: dist,
  target: "browser",
  jsx: { runtime: "automatic", development: false },
  splitting: true,
  plugins: [
    {
      name: "font-assets",
      setup(build) {
        build.onResolve({ filter: /\.woff2?$/ }, async ({ path, resolveDir }) => {
          const font = Bun.file(resolve(resolveDir, path));
          const bytes = await font.bytes();
          const name = `${Bun.hash(bytes).toString(16)}-${basename(path)}`;
          await Bun.write(join(dist, "fonts", name), bytes);
          return { path: `./fonts/${name}`, external: true };
        });
      },
    },
  ],
});
for (const family of ["inter", "onest"]) {
  const license = Bun.file(join(import.meta.dir, "node_modules/@fontsource", family, "LICENSE"));
  await Bun.write(join(dist, "fonts", `${family}-LICENSE.txt`), license);
}
// Keep the root re-exports intact so they forward external SDK exports from components.js.
const facade = await Bun.file(join(source, "index.ts")).text();
await Bun.write(join(dist, "index.js"), new Bun.Transpiler({ loader: "ts" }).transformSync(facade));
await Bun.write(join(dist, "styles.d.css.ts"), Bun.file(join(source, "styles.d.css.ts")));
