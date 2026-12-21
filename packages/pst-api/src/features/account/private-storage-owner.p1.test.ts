import { expect } from "bun:test";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testProjectHome } from "../../test-utils/test-project-home";
import { createStorageApi } from "../extensions/command-environment/storage";

testProjectHome(
  "the signed-out runtime owner can settle private data without publishing it as project storage",
  async ({ open }) => {
    const origin = "http://127.0.0.1:43124";
    const host = await open({
      host: {
        kind: "runtime",
        runtime: {
          token: "synthetic-runtime-token",
          browserOwnerToken: "synthetic-owner-token",
          instanceId: "private-test-runtime",
          origin: () => origin,
          ownerType: () => "persistent",
          promote: async () => {},
          shutdown: async () => {},
          announceShutdown: () => {},
          subscribe: () => () => {},
        },
      },
    });
    try {
      await host.startupSettled;
      const project = await host.deps.projectService.create({ name: "Private synthetic project" });
      await host.deps.accountService.registerLocalProject(project.id);
      const privateData = host.deps.accountService.privateData;
      const privateFiles = privateData.storage(project.id, "example.private");
      let lateWrite = () => privateFiles.write("opaque-key", "late content");
      if (host.deps.extensionApiMode.storage === "records") {
        // Existing owner-only files remain exportable through the account API.
        await privateFiles.write("opaque-key", "synthetic owner-only content");
        const shared = host.deps.recordsService!.forOwner({ projectId: project.id, ownerId: "example.private" });
        expect(await shared.get("opaque-key")).toBeUndefined();
        expect(await privateData.storage(project.id, "example.other").read("opaque-key")).toBeUndefined();
      } else {
        const context = (extensionId: string, privateAuthority = true) =>
          createStorageApi(host.deps, {
            projectId: project.id,
            extensionId,
            extensionInstanceId: "synthetic-instance",
            privateAuthority,
          });
        const storage = context("example.private");
        lateWrite = () => storage.private!.write("opaque-key", "late content");
        await storage.private!.write("opaque-key", "synthetic owner-only content");
        expect(await storage.get("opaque-key")).toBeUndefined();
        const shared = await host.deps.extensionStorageService!.open({
          owner: { workbenchId: project.id, extensionId: "example.private" },
        });
        expect(await shared.scopedRecords("project", project.id).read(storage.records.id("opaque-key"))).toMatchObject({
          exists: false,
          value: null,
          asset: null,
        });
        expect(await context("example.other").private!.read("opaque-key")).toBeUndefined();
        expect(() => context("example.private", false).private!.read("opaque-key")).toThrow("verified invocation");
      }
      const path = `/v1/account/projects/${project.id}/private-data`;
      const ordinary = await host.app.request(`${origin}${path}/delete`, {
        method: "POST",
        headers: { authorization: "Bearer synthetic-runtime-token" },
      });
      expect(ordinary.status).toBe(400);
      const bootstrap = await host.app.request(`${origin}/runtime/browser-login`, {
        method: "POST",
        headers: {
          authorization: "Bearer synthetic-runtime-token",
          "x-pstdio-owner-bootstrap": "synthetic-owner-token",
        },
      });
      const { url } = (await bootstrap.json()) as { url: string };
      const code = new URLSearchParams(new URL(url).hash.slice(1)).get("browser-login");
      const redemption = await host.app.request(`${origin}/runtime/browser-session`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
        },
        body: JSON.stringify({ code }),
      });
      const { secret } = (await redemption.json()) as { secret: string };
      const headers = { authorization: `Bearer ${secret}`, origin };
      const exported = await host.app.request(`${origin}${path}/export`, { method: "POST", headers });
      expect(exported.status).toBe(200);
      expect(await exported.json()).toEqual([
        { extensionId: "example.private", key: "opaque-key", text: "synthetic owner-only content" },
      ]);
      const deleted = await host.app.request(`${origin}${path}/delete`, { method: "POST", headers });
      expect(deleted.status).toBe(200);
      await expectRejection(lateWrite()).toThrow();
    } finally {
      await host.close();
    }
  },
);

testProjectHome(
  "private text cannot be written into a shared project workspace",
  async ({ open, home, root: workspace }) => {
    const host = await open();
    try {
      await host.startupSettled;
      const project = await host.deps.projectService.create({ name: "Project containing state" });
      await host.deps.workspaceService.ensureDefault({
        project_id: project.id,
        root_path: workspace,
        name: "Workspace",
      });
      await host.deps.accountService.registerLocalProject(project.id);
      await expectRejection(
        host.deps.accountService.privateData
          .storage(project.id, "example.private")
          .write("note", "synthetic private text"),
      ).toThrow("outside the shared project tree");
      expect((await readdir(home)).filter((entry) => entry.endsWith(".private-projects"))).toEqual([]);
    } finally {
      await host.close();
    }
  },
);

testProjectHome(
  "adding a workspace and saving private text share the same device boundary",
  async ({ open, home, root: parent }) => {
    const safe = join(parent, "safe-workspace");
    await mkdir(safe);
    const host = await open();
    try {
      await host.startupSettled;
      const project = await host.deps.projectService.create({ name: "Private source" });
      await host.deps.workspaceService.ensureDefault({ project_id: project.id, root_path: safe, name: "Source" });
      await host.deps.accountService.registerLocalProject(project.id);
      const privateText = host.deps.accountService.privateData.storage(project.id, "example.private");
      await privateText.write("note", "synthetic private text");

      const other = await host.deps.projectService.create({ name: "Other project" });
      const bind = () =>
        host.deps.workspaceService.ensureDefault({
          project_id: other.id,
          root_path: parent,
          name: "Containing workspace",
        });
      const reply = await host.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Containing project",
          initial_workspace: { provider_id: "pstdio.root", params: { path: parent } },
        }),
      });

      expect(reply.status).toBe(400);
      expect((await reply.json()).error).toContain("does not contain this device's private project data");
      expect(await privateText.read("note")).toBe("synthetic private text");

      const privateRoot = join(home, "native-account.json.private-projects");
      const [device] = await readdir(privateRoot);
      const [ownerDirectory] = await readdir(join(privateRoot, device));
      const stored = join(privateRoot, device, ownerDirectory);
      const [bytes] = (await readdir(stored)).filter((name) => name !== "manifest.json");
      await rm(join(stored, bytes));
      expect(await privateText.read("note")).toBeUndefined();
      await expectRejection(bind()).toThrow("does not contain this device's private project data");
      await privateText.delete("note");
      await expectRejection(bind()).toThrow("does not contain this device's private project data");
      await host.deps.accountService.privateData.delete(project.id, true);

      await bind();
      const fresh = await host.deps.projectService.create({ name: "Third project" });
      await host.deps.accountService.registerLocalProject(fresh.id);
      const unrelated = host.deps.accountService.privateData.storage(fresh.id, "example.private");
      await expectRejection(unrelated.write("note", "another entry")).toThrow("outside the shared project tree");
      expect(await unrelated.read("note")).toBeUndefined();
    } finally {
      await host.close();
    }
  },
);
