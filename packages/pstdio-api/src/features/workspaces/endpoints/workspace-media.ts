import type { OpenAPIHono } from "@hono/zod-openapi";
import { createWorkspaceFilesMount } from "pstdio-extensions";
import { z } from "zod";
import type { AppBindings } from "../../../types";
import { readDeviceCommandResult } from "../../account/device-command-response";
import type { WorkspacesRouteDeps } from "../deps";
import { resolveWorkspaceExecutionTarget } from "../workspace-provider-execution-target";
import { mapFileError } from "./workspace-files";

const chunkBytes = 256 * 1024;

const localMedia = async (deps: WorkspacesRouteDeps, id: string, path: string) => {
  if (!/\.mp4$/i.test(path)) return { status: 415 } as const;
  const target = await resolveWorkspaceExecutionTarget(deps, id, "files:read");
  if (!target) return { status: 404 } as const;
  try {
    const entry = await createWorkspaceFilesMount(target.root).resolveEntryPath(path);
    if (entry.type !== "file") return { status: 415 } as const;
    const file = Bun.file(entry.absolutePath);
    return { status: 200, file, size: file.size } as const;
  } catch (error) {
    return { status: mapFileError(error).status };
  }
};

// Device commands carry JSON. Read only the requested chunk, after checking the mount on each call.
export const readDeviceMedia = async (
  deps: WorkspacesRouteDeps,
  command: { id: string; path: string; offset?: number; length?: number },
) => {
  const { id, path, offset, length } = command;
  const media = await localMedia(deps, id, path);
  if (media.status !== 200) return { status: media.status, body: { error: "Video unavailable" } };
  const { file, size } = media;
  if (offset === undefined || length === undefined) return { status: 200, body: { size } };
  const bytes = await file.slice(offset, offset + Math.min(length, chunkBytes)).arrayBuffer();
  return { status: 200, body: { size, data: Buffer.from(bytes).toString("base64") } };
};

const mediaRange = (size: number, header: string | null) => {
  if (header === null) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) return;
  return { start, end };
};

const remoteMedia = async (deps: WorkspacesRouteDeps, id: string, path: string, signal: AbortSignal) => {
  const workspace = await deps.personalHistoryService.getWorkspace(id);
  if (!workspace) return { status: 404 } as const;
  const read = (offset?: number, length?: number) =>
    readDeviceCommandResult(
      deps.accountService,
      workspace.project_id,
      workspace.device.id,
      { type: "workspace.readMedia", id, path, ...(offset === undefined ? {} : { offset, length }) },
      signal,
    );
  const result = await read();
  if (result.status !== 200) return { status: result.status };
  const { size } = z.object({ size: z.number().int().nonnegative() }).parse(result.body);
  const stream = (start: number, end: number) =>
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        signal.throwIfAborted();
        if (start > end) {
          controller.close();
          return;
        }
        const length = Math.min(chunkBytes, end - start + 1);
        const chunk = await read(start, length);
        if (chunk.status !== 200) throw new Error("Remote media unavailable");
        const body = z
          .object({ size: z.literal(size), data: z.string().max(4 * Math.ceil(length / 3)) })
          .parse(chunk.body);
        const bytes = Buffer.from(body.data, "base64");
        if (bytes.length !== length) throw new Error("Incomplete video range");
        controller.enqueue(bytes);
        start += length;
        if (start > end) controller.close();
      },
    });
  return { status: 200, size, stream } as const;
};

export const workspaceMediaResponse = async (deps: WorkspacesRouteDeps, id: string, path: string, request: Request) => {
  if (!path) return new Response(null, { status: 400 });
  const media = (await deps.workspaceService.get(id))
    ? await localMedia(deps, id, path)
    : await remoteMedia(deps, id, path, request.signal);
  if (!("size" in media) || media.size === undefined) return new Response(null, { status: media.status });
  const { size } = media;
  const header = request.headers.get("range");
  const range = mediaRange(size, header);
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Type": "video/mp4",
    "Content-Security-Policy": "default-src 'none'; media-src 'self'; sandbox",
  });
  if (!range) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = range;
  if (header) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  const body = "file" in media ? media.file.slice(start, end + 1).stream() : media.stream(start, end);
  return new Response(body, { status: header ? 206 : 200, headers });
};

export const registerWorkspaceMedia = (app: OpenAPIHono<AppBindings>, deps: WorkspacesRouteDeps) => {
  app.get("/workspaces/:id/media", (c) =>
    workspaceMediaResponse(deps, c.req.param("id"), c.req.query("path") ?? "", c.req.raw),
  );
};
