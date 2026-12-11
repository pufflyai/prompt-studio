import { prepareRegistryPublication } from "../src/features/extensions/prepare-registry-publication";

const [source, output, ...artifacts] = Bun.argv.slice(2);
if (!source || !output || !process.env.PSTDIO_HOME)
  throw new Error("Preparation requires a source, output and isolated home.");
await prepareRegistryPublication(source, output, {
  runtime: artifacts.length === 0 || artifacts.includes("runtime"),
  preview: artifacts.includes("preview"),
});
