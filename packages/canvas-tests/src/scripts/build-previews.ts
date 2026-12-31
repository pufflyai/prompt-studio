// Prompt Studio's canvases are built exactly as any project's: by `pstdio-canvas build`. The
// verification page then renders that build through UI Canvas's own view code.
const run = async (command: string[]) => {
  const child = Bun.spawn(command, { cwd: "../..", stdout: "inherit", stderr: "inherit" });
  if (await child.exited) process.exit(1);
};
const out = "__test-tmp__/canvas-verification/build";
await run(["bun", "x", "--no-install", "pstdio-canvas", "build", "--out", out]);
// The build succeeds when some canvases fail; verification must not pass with broken canvases.
type Preview = { id: string; source?: string; title: string; error?: string };
const manifest: { canvases: Preview[] } = await Bun.file(`../../${out}/manifest.json`).json();
const failed = manifest.canvases.filter((canvas) => canvas.error);
if (failed.length) {
  for (const canvas of failed) console.error(`${canvas.id}: ${canvas.error}`);
  process.exit(1);
}
// These folders belong to this repository. Other projects choose their own catalog structure.
const categories = new Set(["Design system", "Product", "Extensions", "Website", "Proposals"]);
const titles = new Set<string>();
const folders = new Set<string>();
for (const { id, source = id, title } of manifest.canvases) {
  const parts = title.split("/");
  const [category] = parts;
  if (!categories.has(category) || parts.length < 2 || parts.some((part) => !part.trim())) {
    throw new Error(`${source}: choose a catalog group from the Canvas coverage guide for "${title}"`);
  }
  if (source.includes("/proposals/") !== (category === "Proposals")) {
    throw new Error(`${source}: keep Proposals titles and proposals/ folders together`);
  }
  if (/^(?:\.pstdio\/)?extensions\//.test(source) && category !== "Proposals" && category !== "Extensions") {
    throw new Error(`${source}: group "${title}" under Extensions/<extension name>`);
  }
  if (category === "Extensions" && parts.length < 3) {
    throw new Error(`${source}: use Extensions/<extension name>/<example>`);
  }
  if (titles.has(title)) throw new Error(`${source}: duplicate canvas title "${title}"`);
  titles.add(title);
  for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
}
for (const title of titles) {
  if (folders.has(title)) throw new Error(`"${title}" is both a canvas and a folder. Use "${title}/Overview".`);
}
await run(["bun", "extensions/canvas/scripts/build-verification.ts"]);

export {};

await run([
  "bun",
  "packages/pst-dashboard/scripts/build-workbench-browser-fixtures.ts",
  "canvas",
  "__test-tmp__/canvas-verification/dist/compiled",
]);
