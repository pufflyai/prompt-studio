import { join } from "node:path";
import { identifyTours, readTours } from "../extensions/pstdio-dev/src/tour/model";

export async function tourAssets() {
  const tours = identifyTours(readTours());
  const build = async (file: string) => {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, "../extensions/pstdio-dev/src/tour", file)],
      minify: true,
      target: "browser",
      format: "iife",
      define: { "process.env.NODE_ENV": '"production"', PREVIEW_TOURS: JSON.stringify(tours) },
    });
    if (!result.success) throw new AggregateError(result.logs, "Could not build the preview tour");
    return result.outputs.find((output) => output.kind === "entry-point" && output.path.endsWith(".js"))!.text();
  };
  const [script, frame] = await Promise.all([build("main.tsx"), build("frame.ts")]);
  return { script, frame };
}

if (import.meta.main) {
  const { script, frame } = await tourAssets();
  await Bun.write("/tmp/psdev-tour.js", script);
  await Bun.write("/tmp/psdev-frame.js", frame);
}
