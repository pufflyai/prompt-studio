import { defineCommand, l10n, params, streamOf } from "@pstdio/sdk/extensions";
import { buildFiles, readBuild } from "./build-mount";
import { findCanvasEntry, toCanvas } from "./canvas-model";
import { layoutChanged } from "./events";
import { readFrameAssets } from "./frames/module-graph";
import { object } from "./layout";
import { layoutRecordId, loadLayout, saveLayout } from "./layout-store";
import { studyCommands } from "./motion/study-commands";
import { canvasTarget, canvasUrl } from "./navigation";
import { parameterCommands } from "./parameters/commands";
import { authorizeCanvas, resolveCanvasCommand, resolveCanvases } from "./resource";
import { shaderCommands } from "./shaders/commands";

const canvasParam = { canvas: params.text({ required: true, label: "Canvas file" }) };

const readCanvas = async (ctx: Parameters<typeof buildFiles>[0], id: string) => {
  const build = await readBuild(buildFiles(ctx));
  if (build.status === "ready") {
    const entry = findCanvasEntry(build.manifest, id);
    if (entry) return toCanvas(build.manifest, entry);
  }
  throw new Error(`Canvas "${id}" does not exist. Run \`pstdio-canvas watch\` to build it.`);
};

export const commands = {
  ...parameterCommands,
  ...studyCommands,
  ...shaderCommands,
  "preview.assets": defineCommand({
    id: "preview.assets",
    title: l10n("command.previewAssets", "Load preview assets"),
    params: {
      source: params.text({ required: true }),
      cached: params.json({ required: true }),
    },
    async run(ctx, input) {
      const files = buildFiles(ctx);
      const request = { source: input.source, cached: input.cached as string[] };
      const read = async (fresh: boolean) => {
        const build = await readBuild(files, { fresh });
        if (build.status !== "ready" || !files) throw new Error("The canvas build is not available");
        return readFrameAssets(build.manifest.frames, request, (path) => files.readText(path));
      };
      // A new build can replace modules between reading the manifest and reading them.
      return read(false).catch(() => read(true));
    },
  }),
  // The view reads one canvas, or the first one when none is chosen, with the build's state.
  "canvas.read": defineCommand({
    id: "canvas.read",
    title: l10n("command.readCanvas", "Read canvas"),
    params: { canvas: params.text({ label: "Canvas file" }) },
    async run(ctx, input) {
      const build = await readBuild(buildFiles(ctx));
      if (build.status !== "ready") return { status: build.status };
      const { manifest } = build;
      if (!manifest.canvases.length) return { status: "empty" as const };
      const entry = findCanvasEntry(manifest, input.canvas) ?? manifest.canvases[0];
      return { status: "ready" as const, canvas: entry && toCanvas(manifest, entry) };
    },
  }),
  resolve: resolveCanvasCommand,
  "resolve-canvases": resolveCanvases,
  "authorize-live": authorizeCanvas,
  list: defineCommand({
    id: "list",
    title: "List canvases",
    cli: true,
    async run(ctx) {
      const build = await readBuild(buildFiles(ctx));
      const canvases = build.status === "ready" ? build.manifest.canvases : [];
      return {
        status: build.status,
        canvases: canvases.map(({ id, name, group, frames, error }) => ({
          id,
          name,
          group,
          previewCount: frames.length,
          ...(error ? { error } : {}),
          href: canvasUrl(ctx.projectId, id),
        })),
      };
    },
  }),
  open: defineCommand({
    id: "open",
    title: "Open canvas",
    cli: true,
    params: canvasParam,
    async run(ctx, input) {
      const canvas = await readCanvas(ctx, input.canvas);
      const target = canvasTarget(canvas.id, canvas.name, ctx.projectId);
      await ctx.navigation.open(target);
      return { target, href: canvasUrl(ctx.projectId, canvas.id) };
    },
  }),
  "layout.watch": defineCommand({
    id: "layout.watch",
    title: l10n("command.watchLayout", "Watch saved frame positions"),
    params: canvasParam,
    stream: streamOf<{ changed: true }>(),
    async run(ctx, input) {
      const canvas = await readCanvas(ctx, input.canvas);
      const record = layoutRecordId(ctx.storage, canvas);
      let pending = true;
      let wake = () => {};
      const changed = () => {
        pending = true;
        wake();
      };
      const observer = ctx.storage.observe(changed, { recordIds: [record], signal: ctx.signal });
      ctx.signal.addEventListener("abort", changed);
      try {
        while (!ctx.signal.aborted) {
          if (!pending)
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          if (ctx.signal.aborted) break;
          pending = false;
          await ctx.stream.write({ changed: true });
        }
      } finally {
        ctx.signal.removeEventListener("abort", changed);
        observer.close();
      }
    },
  }),
  "layout.read": defineCommand({
    id: "layout.read",
    title: "Read canvas layout",
    cli: true,
    params: canvasParam,
    async run(ctx, input) {
      return loadLayout(ctx.storage, await readCanvas(ctx, input.canvas));
    },
  }),
  "layout.update": defineCommand({
    id: "layout.update",
    title: "Update canvas layout",
    cli: true,
    mutating: true,
    params: { ...canvasParam, change: params.json({ required: true, label: "Frame positions" }) },
    async run(ctx, input) {
      const change = object(input.change);
      if (change.camera !== undefined || change.themes !== undefined)
        throw new Error("layout.update changes frame positions only. The camera and frame themes stay on each device.");
      const canvas = await readCanvas(ctx, input.canvas);
      const next = await saveLayout(ctx.storage, canvas, change);
      if (Object.keys(object(change.positions)).length) await ctx.events.emit(layoutChanged, { canvas: canvas.id });
      return next;
    },
  }),
};
