import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { folderWorkspaceCapabilities } from "pstdio-db";
import type { Json } from "pstdio-sync-contracts";
import { git } from "pstdio-wt";
import type { RelayDeps } from "../../../services/relay/deps";
import { createDeviceCommandExecutor } from "../../../services/relay/device-command-executor";
import type { AppBindings } from "../../../types";
import type { WorkspacesRouteDeps } from "../deps";
import { createMediaGrants } from "../workspace-media-grants";
import { resolveWorkspaceEntryHandler, resolveWorkspaceEntryRoute } from "./resolve-workspace-entry";
import {
  createWorkspaceDirectoryHandler,
  createWorkspaceDirectoryRoute,
  createWorkspaceFileHandler,
  createWorkspaceFileRoute,
  deleteWorkspaceEntryHandler,
  deleteWorkspaceEntryRoute,
  getWorkspaceFileHandler,
  getWorkspaceFileRoute,
  listWorkspaceFilesHandler,
  listWorkspaceFilesRoute,
  moveWorkspaceEntryHandler,
  moveWorkspaceEntryRoute,
  writeWorkspaceFileHandler,
  writeWorkspaceFileRoute,
} from "./workspace-files";
import { registerWorkspaceMedia } from "./workspace-media";

const MAX_FILE_BYTES = 1024 * 1024;

let app: OpenAPIHono<AppBindings>;
let root: string;
let repoRoot: string;
let outside: string;
const workspaces = new Map<string, { id: string; project_id: string; root_path: string | null }>();

const deps = {
  personalHistoryService: { getWorkspace: async () => null },
  workspaceService: {
    get: async (id: string) => {
      const row = workspaces.get(id);
      return row
        ? {
            ...row,
            execution_kind: "local",
            provider_state: "ready",
            provider_id: "pstdio.root",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }
        : null;
    },
  },
} as unknown as WorkspacesRouteDeps;

const requestPath = (workspaceId: string, path: string) =>
  `/workspaces/${workspaceId}/file?path=${encodeURIComponent(path)}`;
const entryPath = (workspaceId: string, path: string) =>
  `/workspaces/${workspaceId}/entry?path=${encodeURIComponent(path)}`;
const directoryPath = (workspaceId: string, path: string) =>
  `/workspaces/${workspaceId}/directory?path=${encodeURIComponent(path)}`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pstdio-workspace-files-"));
  repoRoot = mkdtempSync(join(tmpdir(), "pstdio-workspace-files-repo-"));
  outside = mkdtempSync(join(tmpdir(), "pstdio-workspace-files-outside-"));
  workspaces.clear();
  workspaces.set("workspace-1", { id: "workspace-1", project_id: "project-1", root_path: root });
  workspaces.set("default", { id: "default", project_id: "project-1", root_path: repoRoot });
  workspaces.set("orphan", { id: "orphan", project_id: "project-without-repos", root_path: null });
  app = new OpenAPIHono<AppBindings>();
  app.openapi(listWorkspaceFilesRoute, listWorkspaceFilesHandler(deps));
  app.openapi(resolveWorkspaceEntryRoute, resolveWorkspaceEntryHandler(deps));
  registerWorkspaceMedia(app, deps);
  app.openapi(getWorkspaceFileRoute, getWorkspaceFileHandler(deps));
  app.openapi(createWorkspaceDirectoryRoute, createWorkspaceDirectoryHandler(deps));
  app.openapi(createWorkspaceFileRoute, createWorkspaceFileHandler(deps));
  app.openapi(writeWorkspaceFileRoute, writeWorkspaceFileHandler(deps));
  app.openapi(moveWorkspaceEntryRoute, moveWorkspaceEntryHandler(deps));
  app.openapi(deleteWorkspaceEntryRoute, deleteWorkspaceEntryHandler(deps));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe("GET /workspaces/:id/files", () => {
  test("reports Git-ignored entries, honoring tracked files, nested rules and plain folders", async () => {
    writeFileSync(join(root, ".gitignore"), "*.log\n.cache/\n!keep.log\n");
    const ignoredNames = ["debug.log", ...(process.platform === "win32" ? [] : ["line\nbreak.log"])];
    for (const name of [...ignoredNames, "tracked.log", "keep.log"]) writeFileSync(join(root, name), "text");
    mkdirSync(join(root, ".cache"));
    writeFileSync(join(root, ".cache/data.json"), "{}");
    const list = async (path = "", query?: string) => {
      const params = new URLSearchParams({ path, ...(query ? { query } : {}) });
      const response = await app.request(`/workspaces/workspace-1/files?${params}`);
      expect(response.status).toBe(200);
      return (await response.json()).entries as { path: string; git_ignored?: boolean }[];
    };
    expect((await list()).some((entry) => entry.git_ignored)).toBe(false);
    await git(root, ["init"]);
    await git(root, ["add", "--force", "tracked.log"]);
    const entries = new Map((await list()).map((entry) => [entry.path, entry.git_ignored]));
    for (const name of ignoredNames) expect(entries.get(name)).toBe(true);
    expect(entries.get(".cache")).toBe(true);
    expect(entries.get("tracked.log")).not.toBe(true);
    expect(entries.get("keep.log")).not.toBe(true);
    expect((await list(".cache"))[0]?.git_ignored).toBe(true);
    expect((await list("", "debug"))[0]?.git_ignored).toBe(true);
    await git(outside, ["init"]);
    writeFileSync(join(outside, ".gitignore"), "*.tmp\n");
    await git(outside, ["add", ".gitignore"]);
    await git(outside, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Initial"]);
    const commit = await git(outside, ["rev-parse", "HEAD"]);
    // Set up the nested checkout and gitlink without running the submodule shell script on Windows.
    await git(outside, ["worktree", "add", "--detach", join(root, "module"), commit]);
    writeFileSync(
      join(root, ".gitmodules"),
      `[submodule "module"]\n\tpath = module\n\turl = ${relative(root, outside).replaceAll("\\", "/")}\n`,
    );
    await git(root, ["add", "--force", ".gitmodules"]);
    await git(root, ["update-index", "--add", "--cacheinfo", `160000,${commit},module`]);
    writeFileSync(join(root, "module/debug.tmp"), "Submodule ignored file");
    const matches = new Map((await list("", "debug")).map((entry) => [entry.path, entry.git_ignored]));
    expect(matches.get("debug.log")).toBe(true);
    expect(matches.get("module/debug.tmp")).toBe(true);
    expect((await list("module")).find((entry) => entry.path === "module/debug.tmp")?.git_ignored).toBe(true);
  });

  test("lists direct children and searches files and directories without .git", async () => {
    mkdirSync(join(root, ".git"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "match-dir"), { recursive: true });
    writeFileSync(join(root, ".git/match-secret"), "private");
    writeFileSync(join(root, "README.md"), "readme");
    writeFileSync(join(root, "docs/match-notes.md"), "notes");
    writeFileSync(join(root, "match-dir/file.txt"), "text");

    const listResponse = await app.request("/workspaces/workspace-1/files");
    expect(listResponse.status).toBe(200);
    const list = (await listResponse.json()) as {
      workspace_id: string;
      path: string;
      entries: Array<{ path: string; type: string }>;
      truncated: boolean;
    };
    expect(list).toMatchObject({ workspace_id: "workspace-1", path: "", truncated: false });
    expect(list.entries.map(({ path, type }) => ({ path, type }))).toEqual([
      { path: "docs", type: "directory" },
      { path: "match-dir", type: "directory" },
      { path: "README.md", type: "file" },
    ]);

    const searchResponse = await app.request("/workspaces/workspace-1/files?query=match&limit=2");
    expect(searchResponse.status).toBe(200);
    const search = (await searchResponse.json()) as { entries: Array<{ path: string }>; truncated: boolean };
    expect(search.entries.map((entry) => entry.path)).toEqual(["match-dir", "docs/match-notes.md"]);
    expect(search.truncated).toBe(true);
  });

  test("lists files from the selected folder for a default workspace", async () => {
    writeFileSync(join(repoRoot, "README.md"), "default workspace");

    const response = await app.request("/workspaces/default/files");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      workspace_id: "default",
      entries: [{ path: "README.md", type: "file" }],
    });
  });

  test("returns 404 for a workspace without a linked file root", async () => {
    expect((await app.request("/workspaces/orphan/files")).status).toBe(404);
    expect((await app.request("/workspaces/missing/files")).status).toBe(404);
  });
});

describe("GET and PUT /workspaces/:id/file", () => {
  test("reads and replaces an existing UTF-8 text file", async () => {
    writeFileSync(join(root, "notes.md"), "before");

    const readResponse = await app.request(requestPath("workspace-1", "notes.md"));
    expect(readResponse.status).toBe(200);
    expect(await readResponse.json()).toMatchObject({
      workspace_id: "workspace-1",
      path: "notes.md",
      file_name: "notes.md",
      mime_type: "text/markdown",
      encoding: "utf8",
      content: "before",
      editable: true,
    });

    const writeResponse = await app.request(requestPath("workspace-1", "notes.md"), {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "after" }),
    });
    expect(writeResponse.status).toBe(200);
    expect(readFileSync(join(root, "notes.md"), "utf8")).toBe("after");
  });

  test("reads and replaces a default workspace file in the selected folder", async () => {
    writeFileSync(join(repoRoot, "notes.md"), "before");

    const readResponse = await app.request(requestPath("default", "notes.md"));
    expect(readResponse.status).toBe(200);
    expect(await readResponse.json()).toMatchObject({
      workspace_id: "default",
      path: "notes.md",
      content: "before",
      editable: true,
    });

    const writeResponse = await app.request(requestPath("default", "notes.md"), {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "after" }),
    });
    expect(writeResponse.status).toBe(200);
    expect(readFileSync(join(repoRoot, "notes.md"), "utf8")).toBe("after");
  });

  test("returns a supported image as a read-only data URL", async () => {
    writeFileSync(join(root, "pixel.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const response = await app.request(requestPath("workspace-1", "pixel.png"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      mime_type: "image/png",
      encoding: "base64",
      data_url: "data:image/png;base64,iVBORw==",
      editable: false,
    });
  });

  test("rejects missing, binary, and oversized files without creating files", async () => {
    writeFileSync(join(root, "binary.bin"), Buffer.from([0, 1, 2]));
    writeFileSync(join(root, "large.txt"), "x".repeat(MAX_FILE_BYTES + 1));

    expect((await app.request(requestPath("workspace-1", "missing.txt"))).status).toBe(404);
    expect((await app.request(requestPath("workspace-1", "binary.bin"))).status).toBe(415);
    expect((await app.request(requestPath("workspace-1", "large.txt"))).status).toBe(413);

    const createResponse = await app.request(requestPath("workspace-1", "missing.txt"), {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "new" }),
    });
    expect(createResponse.status).toBe(404);
  });

  test("rejects unsafe paths and symlink escapes", async () => {
    writeFileSync(join(outside, "secret.txt"), "secret");
    symlinkSync(outside, join(root, "escape"), "junction");
    const unsafePaths = ["../secret.txt", "/etc/passwd", "C:/secret.txt", "nested\\secret.txt", "escape/secret.txt"];

    for (const path of unsafePaths) {
      expect((await app.request(requestPath("workspace-1", path))).status).toBe(400);
    }
  });
});

describe("workspace file mutations", () => {
  test("creates an empty workspace directory", async () => {
    mkdirSync(join(root, "docs"));

    const response = await app.request(directoryPath("workspace-1", "docs/generated"), { method: "POST" });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ path: "docs/generated", name: "generated", type: "directory" });
    expect(existsSync(join(root, "docs/generated"))).toBe(true);
  });

  test("creates an empty text file and deletes it", async () => {
    mkdirSync(join(root, "docs"));
    const path = requestPath("workspace-1", "docs/new.md");

    const createResponse = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "" }),
    });
    expect(createResponse.status).toBe(201);
    expect(await createResponse.json()).toMatchObject({
      workspace_id: "workspace-1",
      path: "docs/new.md",
      encoding: "utf8",
      content: "",
      editable: true,
    });
    expect(readFileSync(join(root, "docs/new.md"), "utf8")).toBe("");

    const deleteResponse = await app.request(entryPath("workspace-1", "docs/new.md"), { method: "DELETE" });
    expect(deleteResponse.status).toBe(204);
    expect(() => readFileSync(join(root, "docs/new.md"), "utf8")).toThrow();
  });

  test("moves files and directories through the entry endpoint without overwriting the destination", async () => {
    mkdirSync(join(root, "docs"));
    mkdirSync(join(root, "source/nested"), { recursive: true });
    writeFileSync(join(root, "notes.md"), "notes");
    writeFileSync(join(root, "docs/existing.md"), "keep");
    writeFileSync(join(root, "source/nested/file.md"), "nested");

    const moveResponse = await app.request(entryPath("workspace-1", "notes.md"), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationPath: "docs/renamed.md" }),
    });
    expect(moveResponse.status).toBe(204);
    expect(existsSync(join(root, "notes.md"))).toBe(false);
    expect(readFileSync(join(root, "docs/renamed.md"), "utf8")).toBe("notes");

    const directoryResponse = await app.request(entryPath("workspace-1", "source"), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destination_path: "docs/source-renamed" }),
    });
    expect(directoryResponse.status).toBe(204);
    expect(existsSync(join(root, "source"))).toBe(false);
    expect(readFileSync(join(root, "docs/source-renamed/nested/file.md"), "utf8")).toBe("nested");

    const duplicateResponse = await app.request(entryPath("workspace-1", "docs/renamed.md"), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destination_path: "docs/existing.md" }),
    });
    expect(duplicateResponse.status).toBe(409);
    expect(readFileSync(join(root, "docs/existing.md"), "utf8")).toBe("keep");

    const recursiveResponse = await app.request(entryPath("workspace-1", "docs"), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destination_path: "docs/source-renamed/docs" }),
    });
    expect(recursiveResponse.status).toBe(400);
  });

  test("rejects duplicate, missing-parent, and unsafe targets and deletes directories", async () => {
    writeFileSync(join(root, "existing.md"), "keep");
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".git/config"), "protected");
    mkdirSync(join(root, "docs/nested"), { recursive: true });
    writeFileSync(join(root, "docs/nested/file.md"), "nested");

    const duplicate = await app.request(requestPath("workspace-1", "existing.md"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "replace" }),
    });
    expect(duplicate.status).toBe(409);
    expect(readFileSync(join(root, "existing.md"), "utf8")).toBe("keep");

    const missingParent = await app.request(requestPath("workspace-1", "missing/new.md"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "new" }),
    });
    expect(missingParent.status).toBe(404);
    expect((await app.request(entryPath("workspace-1", "docs"), { method: "DELETE" })).status).toBe(204);
    expect(existsSync(join(root, "docs"))).toBe(false);
    expect((await app.request(entryPath("workspace-1", ".git"), { method: "DELETE" })).status).toBe(415);
    expect(existsSync(join(root, ".git/config"))).toBe(true);
    expect((await app.request(entryPath("workspace-1", "../outside.md"), { method: "DELETE" })).status).toBe(400);
  });
});

test("host entry resolution protects symlink ancestors and supports files and directories", async () => {
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "one.bin"), new Uint8Array([0, 1, 2]));
  writeFileSync(join(outside, "secret.txt"), "private");
  symlinkSync(outside, join(root, "alias"), "dir");
  expect(await (await app.request(entryPath("workspace-1", "src/one.bin"))).json()).toEqual({
    absolutePath: realpathSync(join(root, "src", "one.bin")),
    type: "file",
  });
  expect(await (await app.request(entryPath("workspace-1", "src"))).json()).toEqual({
    absolutePath: realpathSync(join(root, "src")),
    type: "directory",
  });
  for (const path of ["alias/secret.txt", "../private", ".git/config", "missing"])
    expect((await app.request(entryPath("workspace-1", path))).status).toBe(404);
  expect((await app.request(entryPath("orphan", "src"))).status).toBe(404);
});

test("seeks beyond the preview limit and protects workspace media", async () => {
  const size = MAX_FILE_BYTES + 5;
  writeFileSync(join(root, "demo.MP4"), Buffer.concat([Buffer.alloc(MAX_FILE_BYTES), Buffer.from("hello")]));
  const get = (path: string, range?: string, id = "workspace-1") =>
    app.request(`/workspaces/${id}/media?path=${encodeURIComponent(path)}`, { headers: range ? { range } : {} });
  const preview = requestPath("workspace-1", "demo.MP4");
  expect(await (await app.request(preview)).json()).toEqual({
    workspace_id: "workspace-1",
    path: "demo.MP4",
    file_name: "demo.MP4",
    mime_type: "video/mp4",
    size,
    encoding: "base64",
    editable: false,
  });
  const overwrite = await app.request(preview, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "replacement" }),
  });
  expect(overwrite.status).toBe(415);
  const response = await get("demo.MP4", `bytes=${MAX_FILE_BYTES}-`);
  expect(response.status).toBe(206);
  expect(response.headers.get("content-type")).toBe("video/mp4");
  expect(response.headers.get("accept-ranges")).toBe("bytes");
  expect(response.headers.get("content-range")).toBe(`bytes ${MAX_FILE_BYTES}-${size - 1}/${size}`);
  expect(response.headers.get("content-length")).toBe("5");
  expect(await response.text()).toBe("hello");
  expect(await (await get("demo.MP4", "bytes=-2")).text()).toBe("lo");
  expect((await (await get("demo.MP4")).arrayBuffer()).byteLength).toBe(size);
  const invalid = await get("demo.MP4", `bytes=${size}-`);
  expect(invalid.status).toBe(416);
  expect(invalid.headers.get("content-range")).toBe(`bytes */${size}`);
  expect((await get("missing.mp4")).status).toBe(404);
  expect((await get("demo.MP4", undefined, "orphan")).status).toBe(404);
  expect((await get("demo.txt")).status).toBe(415);
  writeFileSync(join(outside, "demo.mp4"), "private");
  symlinkSync(outside, join(root, "escape"), "junction");
  expect((await get("escape/demo.mp4")).status).toBe(400);
  expect((await get("../demo.mp4")).status).toBe(400);
});

test("remote seeking uses project-scoped device reads bounded to the requested range", async () => {
  const data = Buffer.alloc(MAX_FILE_BYTES + 5, 7);
  writeFileSync(join(root, "recording.mp4"), data);
  const execute = createDeviceCommandExecutor(deps as RelayDeps, "project-1");
  const calls: unknown[] = [];
  const remote = new OpenAPIHono<AppBindings>();
  registerWorkspaceMedia(remote, {
    workspaceService: { get: async () => null },
    personalHistoryService: { getWorkspace: async () => ({ project_id: "project-1", device: { id: "other" } }) },
    accountService: {
      sendDeviceCommand: async (project: string, device: string, command: Json, signal: AbortSignal) => {
        expect([project, device]).toEqual(["project-1", "other"]);
        calls.push(command);
        return execute(command, { signal });
      },
    },
  } as unknown as WorkspacesRouteDeps);
  const result = await remote.request("/workspaces/workspace-1/media?path=recording.mp4", {
    headers: { range: "bytes=10-262154" },
  });
  expect(result.status).toBe(206);
  expect(Buffer.from(await result.arrayBuffer()).equals(data.subarray(10, 262155))).toBe(true);
  expect(calls).toHaveLength(3);
  expect(calls[1]).toMatchObject({ offset: 10, length: 262144 });
  expect(calls[2]).toMatchObject({ offset: 262154, length: 1 });
  const denied = createDeviceCommandExecutor(deps as RelayDeps, "other-project");
  expect(await denied(calls[1] as Json, { signal: new AbortController().signal })).toMatchObject({ status: 404 });
});

test("playback grants bind the original file and expire", async () => {
  let now = 0;
  const grants = createMediaGrants(() => now);
  grants.registerIssuer(app);
  grants.registerPlayback(app, deps);
  writeFileSync(join(root, "first.mp4"), "first");
  writeFileSync(join(root, "second.mp4"), "second");
  const issued = await app.request("/v1/workspaces/workspace-1/media?path=first.mp4", { method: "POST" });
  const { grant } = await issued.json();
  const url = `/v1/workspace-media?grant=${grant}&path=second.mp4`;
  expect(await (await app.request(url)).text()).toBe("first");
  now += 2 * 60 * 60 * 1000;
  expect((await app.request(url)).status).toBe(401);
});
