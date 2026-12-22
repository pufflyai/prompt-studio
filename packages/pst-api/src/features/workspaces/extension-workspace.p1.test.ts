import { expect } from "bun:test";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@pstdio/sdk/client";
import { testProjectHome } from "../../test-utils/test-project-home";
import { createWorkspacesApi } from "../extensions/command-environment/workspaces";

testProjectHome(
  "camelCase and legacy workspace creation return the same public projection",
  async ({ root: base, open }) => {
    const root = join(await realpath(base), "project");
    await mkdir(root);
    const handle = await open();
    try {
      await handle.startupSettled;
      const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => handle.app.fetch(request) });
      try {
        const client = createClient({ baseUrl: server.url.toString() });
        const project = await client.projects.create({
          name: "Workspace shapes",
          initial_workspace: {
            provider_id: "pstdio.root",
            params: { path: root },
          },
        });
        const created = await client.workspaces.create({
          projectId: project.id,
          providerId: "pstdio.root",
          params: { path: root },
        });
        expect(created).toMatchObject({
          projectId: project.id,
          providerId: "pstdio.root",
          rootPath: root,
          project_id: project.id,
        });
        const commands = createWorkspacesApi(handle.deps, { projectId: project.id }, {} as never);
        const legacy = await commands.create({
          project_id: project.id,
          provider_id: "pstdio.root",
          shorthand_base: "WS",
        });
        const current = await commands.create({ providerId: "pstdio.root" });
        expect(current).toEqual(legacy);
        expect(await commands.get(created.id)).toEqual(current);
        expect(await client.workspaces.getByShorthand(project.id, created.workspace_shorthand)).toMatchObject(current);
        expect(await client.workspaces.list(project.id)).toContainEqual(expect.objectContaining(current));
        for (const field of ["provider_ref_json", "provider_error_json", "deleted_at"])
          expect(current).not.toHaveProperty(field);
      } finally {
        server.stop(true);
      }
    } finally {
      await handle.close();
    }
  },
);
