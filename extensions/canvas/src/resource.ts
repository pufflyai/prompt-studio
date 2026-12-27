import { defineCommand, defineResourceKind } from "@pstdio/sdk/extensions";
import { buildFiles, readBuild } from "./build-mount";
import { findCanvasEntry } from "./canvas-model";

const canvasIcon = "gallery-thumbnails";

export const resolveCanvasCommand = defineCommand({
  id: "resolve",
  title: "Resolve canvas",
  async run(ctx) {
    const build = await readBuild(buildFiles(ctx));
    // A link may name the file's current path; every link settles on the canvas's saved ID.
    const canvas = build.status === "ready" ? findCanvasEntry(build.manifest, ctx.resource?.id) : undefined;
    if (!canvas) return null;
    return {
      ...ctx.resource,
      type: "canvas",
      id: canvas.id,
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
