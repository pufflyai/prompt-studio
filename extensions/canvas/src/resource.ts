import { defineCommand, defineResourceKind } from "@pstdio/sdk/extensions";
import { buildFiles, readBuild } from "./build-mount";
import { canvasIdentity, findCanvasEntry } from "./canvas-model";

const canvasIcon = "gallery-thumbnails";

export const resolveCanvasCommand = defineCommand({
  id: "resolve",
  title: "Resolve canvas",
  async run(ctx) {
    const build = await readBuild(buildFiles(ctx));
    const canvas = build.status === "ready" ? findCanvasEntry(build.manifest, ctx.resource?.id) : undefined;
    if (!canvas) return null;
    return {
      ...ctx.resource,
      type: "canvas",
      id: canvasIdentity(canvas),
      label: canvas.name,
      icon: canvasIcon,
      projectId: ctx.projectId,
      extensionId: "pstdio.canvas",
    };
  },
});
export const canvasResource = defineResourceKind({
  id: "canvas",
  label: "Canvas",
  icon: canvasIcon,
  resolve: resolveCanvasCommand.ref,
});
