import { defineCommand, defineResourceKind, l10n, params, type ResourceRef } from "@pstdio/sdk/extensions";
import { buildFiles, readBuild } from "./build-mount";

const canvasIcon = "gallery-thumbnails";

export const resolveCanvasCommand = defineCommand({
  id: "resolve",
  title: "Resolve canvas",
  async run(ctx) {
    const build = await readBuild(buildFiles(ctx));
    const canvas =
      build.status === "ready" ? build.manifest.canvases.find((entry) => entry.id === ctx.resource?.id) : undefined;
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
export const resolveCanvases = defineCommand({
  id: "resolve-canvases",
  title: l10n("command.resolveCanvases", "Resolve shared canvases"),
  readOnly: true,
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, { resources }) {
    const build = await readBuild(buildFiles(ctx));
    if (build.status !== "ready") return [];
    const ids = new Set(build.manifest.canvases.map((canvas) => canvas.id));
    return (resources ?? [])
      .filter(
        (r) =>
          r.extensionId === "pstdio.canvas" && r.projectId === ctx.projectId && r.type === "canvas" && ids.has(r.id),
      )
      .map((resource) => ({ resource }));
  },
});
export const authorizeCanvas = defineCommand({
  id: "authorize-live",
  title: l10n("command.authorizeCanvas", "Check shared canvas access"),
  readOnly: true,
  params: {
    operation: params.text({ required: true }),
    resource: params.json(),
    participant: params.json<{ actor: { kind: string } }>(),
  },
  run: (_, input) => ({
    allowed:
      input.participant?.actor.kind === "human" && ["view", "join-presence", "broadcast"].includes(input.operation),
  }),
});
export const canvasResource = defineResourceKind({
  id: "canvas",
  label: "Canvas",
  icon: canvasIcon,
  resolve: resolveCanvasCommand.ref,
  resolveMany: resolveCanvases.ref,
  authorizeAccess: authorizeCanvas.ref,
  live: {
    state: {
      x: "number",
      y: "number",
      selected: "string",
      dragging: "string",
      left: "number",
      top: "number",
      centerX: "number",
      centerY: "number",
      width: "number",
      height: "number",
    },
    events: { highlight: { id: "string" } },
  },
});
