import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSharedArtifactMount } from "../../services/shared-files/artifact-mount";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { workspaceSessionReadiness } from "../workspaces/workspace-session-readiness";
import { initializeProjectWorkspace } from "./project-folder";

const enableNotesExtension = async (app: EndpointApp, root: string, projectId: string) => {
  const source = join(root, "extension");
  await mkdir(source, { recursive: true });
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({
      name: "documents",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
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

const checkPreparedFolder = (name: string, rebind: boolean) =>
  testProjectHome(name, async ({ open, root }) => {
    const app = await open();
    try {
      await app.startupSettled;
      const project = await app.deps.projectService.create({ name: "Prepared folder" });
      const folder = join(root, project.id);
      await mkdir(folder);
      const initial = { provider_id: "pstdio.root", params: { path: await realpath(folder) } };
      const first = await initializeProjectWorkspace(app.deps, project.id, initial);
      expect(first).toMatchObject({ initializing: false, setup_error: null });
      await enableNotesExtension(app, root, project.id);
      // The stored note has no copy in this folder, so restoring it is observable.
      await createSharedArtifactMount(app.deps, {
        projectId: project.id,
        extensionId: "example.documents",
        repoRoot: join(root, "other-device", project.id),
        name: "documents",
        mountPath: "notes",
      }).writeText("note/content.md", "# Shared note");
      const note = join(first.root_path!, ".pstdio/extension-storage/example.documents/notes/note/content.md");
      expect(existsSync(note)).toBe(false);

      // A restart finds the prepared folder needing setup again.
      await app.deps.workspaceService.setInitializing(first.id, true);
      const readyBeforeFiles: string[] = [];
      let opening: Promise<boolean> | undefined;
      const unsubscribe = app.deps.eventBus.subscribe((event) => {
        if (event.table !== "workspaces") return;
        const row = event.data as Parameters<typeof workspaceSessionReadiness>[0] & { root_path?: string };
        if (row?.id === first.id && workspaceSessionReadiness(row).kind === "ready" && !existsSync(note)) {
          readyBeforeFiles.push(row.id);
          opening = Promise.resolve(app.app.request(`/v1/projects/${project.id}/open`, { method: "POST" })).then(
            (response) => response.ok && existsSync(note),
          );
        }
      });
      const { environmentId } = await (await app.app.request("/v1/environment")).json();
      const response = await app.app.request(
        rebind ? `/v1/projects/${project.id}/environment-binding` : "/v1/projects",
        {
          method: rebind ? "PUT" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...(rebind && { environmentId }), name: project.name, initial_workspace: initial }),
        },
      );
      expect(response.ok).toBe(true);
      const setup = await app.deps.workspaceService.getDefault(project.id);
      unsubscribe();

      expect(readyBeforeFiles).toEqual([first.id]);
      expect(await opening).toBe(true);
      expect(setup).toMatchObject({ id: first.id, initializing: false, setup_error: null });
      expect(await readFile(note, "utf8")).toBe("# Shared note");
    } finally {
      await app.close();
    }
  });

checkPreparedFolder("sessions start during a prepared folder check while open waits for the binding", true);
checkPreparedFolder("open waits for file checks when a prepared folder reopens by path", false);
