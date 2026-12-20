import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createSharedArtifactMount } from "../../services/shared-files/artifact-mount";
import { createTestApp } from "../../test-utils/create-test-app";
import { workspaceSessionReadiness } from "../workspaces/workspace-session-readiness";
import { initializeProjectWorkspace } from "./project-folder";

let app: Awaited<ReturnType<typeof createTestApp>>;
let root: string;
const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "project-session-readiness-"));
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  app = await createTestApp();
});
afterAll(async () => {
  await app.close();
  if (previous.home === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previous.home;
  if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
  await rm(root, { recursive: true, force: true });
});

const enableNotesExtension = async (projectId: string) => {
  const source = join(root, "extension");
  await mkdir(source, { recursive: true });
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({
      name: "documents",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  await writeFile(
    join(source, "extension.ts"),
    `export default {
    artifactMounts: [{ id: "notes", ref: { kind: "artifact-mount", id: "notes" }, path: "notes", label: "Notes" }]
  };`,
  );
  const enabled = await app.app.request(`/v1/projects/${projectId}/extensions/installed/documents/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Documents",
      extensionId: "example.documents",
      manifest: { id: "example.documents", name: "documents" },
      name: "documents",
      sourceKind: "local_path",
      sourcePath: source,
      sourceRef: null,
      version: "1.0.0",
    }),
  });
  expect(enabled.status).toBe(200);
};

test("sessions can start in a prepared project folder while its extension files are still being restored", async () => {
  const project = await app.deps.projectService.create({ name: "Prepared folder" });
  const folder = join(root, "project");
  await mkdir(folder);
  const initial = { provider_id: "pstdio.root", params: { path: await realpath(folder) } };
  const first = await initializeProjectWorkspace(app.deps, project.id, initial);
  expect(first).toMatchObject({ initializing: false, setup_error: null });
  await enableNotesExtension(project.id);
  // The stored note has no copy in this folder, so restoring it is observable.
  await createSharedArtifactMount(app.deps, {
    projectId: project.id,
    extensionId: "example.documents",
    repoRoot: join(root, "other-device"),
    name: "documents",
    mountPath: "notes",
  }).writeText("note/content.md", "# Shared note");
  const note = join(first.root_path!, ".pstdio/extension-storage/example.documents/notes/note/content.md");
  expect(existsSync(note)).toBe(false);

  // A restart finds the prepared folder needing setup again.
  await app.deps.workspaceService.setInitializing(first.id, true);
  const readyBeforeFiles: string[] = [];
  const unsubscribe = app.deps.eventBus.subscribe((event) => {
    if (event.table !== "workspaces") return;
    const row = event.data as Parameters<typeof workspaceSessionReadiness>[0] & { root_path?: string };
    if (row?.id === first.id && workspaceSessionReadiness(row).kind === "ready" && !existsSync(note))
      readyBeforeFiles.push(row.id);
  });
  const setup = await initializeProjectWorkspace(app.deps, project.id, initial, undefined, { onlyWhenNeeded: true });
  unsubscribe();

  expect(readyBeforeFiles).toEqual([first.id]);
  expect(setup).toMatchObject({ id: first.id, initializing: false, setup_error: null });
  expect(await readFile(note, "utf8")).toBe("# Shared note");
});
