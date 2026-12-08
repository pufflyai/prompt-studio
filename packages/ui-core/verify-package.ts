import { access, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const staged = join(import.meta.dir, ".publish");
const manifest: typeof import("./package.json") = await Bun.file(join(staged, "package.json")).json();
for (const target of Object.values(manifest.exports)) {
  for (const path of typeof target === "string" ? [target] : Object.values(target)) {
    await access(resolve(staged, path));
  }
}

// Exercise the consumer's package resolution without any monorepo dependencies.
const consumer = await mkdtemp(join(tmpdir(), "ui-core-consumer-"));
try {
  const installed = join(consumer, "node_modules", manifest.name);
  await mkdir(dirname(installed), { recursive: true });
  await cp(staged, installed, { recursive: true });
  const result = Bun.spawnSync({
    cmd: [
      "node",
      "--input-type=module",
      "-e",
      `
      import { resolveTheme } from "@pstdio/ui-core/theme";
      import { resolveGalleryTheme } from "@pstdio/ui-core/examples/gallery-theme";
      import { applyTheme } from "@pstdio/ui-core/runtime";
      if (resolveGalleryTheme({ id: "8-bit", mode: "light" }).mode !== "dark") process.exit(1);
      if (resolveTheme({}, "dark").mode !== "dark" || typeof applyTheme !== "function") process.exit(1);
    `,
    ],
    cwd: consumer,
    stderr: "inherit",
  });
  if (result.exitCode !== 0) throw new Error("The isolated theme consumer failed");

  for (const entry of ["base.css", "fonts.css", "styles.css"]) {
    const path = Bun.resolveSync(`@pstdio/ui-core/${entry}`, consumer);
    const css = await Bun.file(path).text();
    const fonts = [...css.matchAll(/url\(["']?([^)"']+\.woff2?)["']?\)/g)];
    if (css.includes("data:font/") || Boolean(fonts.length) !== (entry !== "base.css"))
      throw new Error(`Unexpected font assets in ${entry}`);
    for (const [, url] of fonts) await access(fileURLToPath(new URL(url, Bun.pathToFileURL(path))));
  }
} finally {
  await rm(consumer, { recursive: true, force: true });
}
