import { defineCommandPaletteResource } from "@pstdio/sdk/extensions";
import { buildChanged, buildFiles, readBuild } from "./build-mount";
import { canvasIdentity } from "./canvas-model";
import { canvasResource, canvasTarget } from "./navigation";

export const canvasResources = defineCommandPaletteResource({
  id: "canvases",
  title: "UI Canvas",
  resourceKind: canvasResource.ref,
  refreshEvents: [buildChanged],
  query: async (ctx, input) => {
    const build = await readBuild(buildFiles(ctx));
    const canvases = build.status === "ready" ? build.manifest.canvases : [];
    const words = input.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return {
      items: canvases
        .filter((canvas) => {
          const frames = canvas.frames.map((frame) => `${frame.name} ${frame.exportName}`).join(" ");
          const text = `${canvas.title} ${canvas.id} ${canvas.previousId ?? ""} ${frames}`.toLowerCase();
          return words.every((word) => text.includes(word));
        })
        .slice(0, input.limit)
        .map((canvas) => ({
          id: canvasIdentity(canvas),
          label: canvas.name,
          icon: canvasResource.icon,
          target: canvasTarget(canvasIdentity(canvas), canvas.name, ctx.projectId),
        })),
    };
  },
});
