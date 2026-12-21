import { expect } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createNativeAccount } from "../../../services/account/native-account";
import { createNativeStore } from "../../../services/account/native-store";
import { createProjectCopyStore } from "../../../services/account/project-copy-store";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import { loadExtensionSource } from "../extension-runtime";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

testProjectHome(
  "publication is explicit, captures package bytes, and checks the observed catalog revision",
  async ({ open, mode, root }) => {
    const app = await open();
    try {
      const project = await app.deps.projectService.create(folderProjectInput({ name: "Published" }));
      const source = createTestExtensionSource({
        extensionApiMode: mode,
        root,
        installName: "unrelated",
        name: "unrelated",
        displayName: "Unrelated",
      });
      const loaded = await loadExtensionSource(source, { extensionApiMode: mode });
      const enabled = await app.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        sourcePath: source,
        extensionId: loaded.metadata.id,
        installName: "unrelated",
        name: "unrelated",
        displayName: "Unrelated",
        manifest: loaded.manifest,
      });
      const path = `/v1/projects/${project.id}/extension-publications`;
      const before = await app.app.request(path);
      expect(before.status).toBe(200);
      const records = (await before.json()) as { recordId: string; revision: string; value: unknown }[];
      expect(records[0].value).toBe(null);
      await writeFile(join(source, "local.txt"), "unpublished");
      expect(((await (await app.app.request(path)).json()) as { value: unknown }[])[0].value).toBe(null);
      const publish = () =>
        app.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "publish",
            instanceId: enabled.instance.id,
            expectedRevision: records[0].revision,
          }),
        });
      const saved = await publish();
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({
        operationId: expect.any(String),
        status: "saved-locally",
        state: "saved-locally",
      });
      const published = (await (await app.app.request(path)).json()) as {
        value: { revision: string };
        asset: { sha256: string };
      }[];
      expect(published[0].value.revision).toBe(published[0].asset.sha256);
      expect((await publish()).status).toBe(409);
      const toggle = await app.app.request(`/v1/projects/${project.id}/extensions/${enabled.instance.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(toggle.status).toBe(200);
      const disabled = (await (await app.app.request(path)).json()) as { value: { enabled: boolean } }[];
      expect(disabled[0]!.value.enabled).toBe(false);

      const preparing = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const pause = async <T>(stage: Promise<T>) => {
        const asset = await stage;
        preparing.resolve();
        await resume.promise;
        return asset;
      };
      if (mode.storage === "records") {
        const records = app.deps.recordsService!;
        const forAssets = records.forAssets;
        records.forAssets = (owner) => {
          const assets = forAssets(owner);
          return { ...assets, stage: (...args) => pause(assets.stage(...args)) };
        };
      } else {
        const stage = app.deps.assetTransferService.stage;
        app.deps.assetTransferService.stage = (...args) => pause(stage(...args));
      }
      const observed = (await (await app.app.request(path)).json()) as { revision: string }[];
      const overlapping = app.app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "publish",
          instanceId: enabled.instance.id,
          expectedRevision: observed[0]!.revision,
        }),
      });
      try {
        await Promise.race([
          preparing.promise,
          Promise.resolve(overlapping).then((response) => {
            throw new Error(`Publication finished before staging paused (HTTP ${response.status})`);
          }),
        ]);
        const newer = await app.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "enabled",
            extensionId: loaded.metadata.id,
            enabled: true,
            expectedRevision: observed[0]!.revision,
          }),
        });
        expect(newer.status).toBe(200);
        expect(await newer.json()).toMatchObject({
          operationId: expect.any(String),
          status: "saved-locally",
          state: "saved-locally",
        });
      } finally {
        resume.resolve();
      }
      expect((await overlapping).status).toBe(409);
      expect(
        ((await (await app.app.request(path)).json()) as { value: { enabled: boolean } }[])[0]!.value.enabled,
      ).toBe(true);
    } finally {
      await app.close();
    }
  },
);

testProjectHome(
  "an ordinary team member can adopt a private package and cannot change the shared extension selection",
  async ({ open, mode, root }) => {
    const app = await open();
    let canPublish = false;
    let workbenchId: string;
    let grantId = "active-project-grant";
    let rotateGrant = false;
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const address = new URL(request.url);
        if (request.headers.get("authorization") !== "Bearer team-device-credential")
          return new Response(null, { status: 401 });
        if (address.pathname === "/v1/workbenches" && address.searchParams.get("accountId") === "team") {
          const list = [{ workbenchId, grantId }];
          if (rotateGrant) grantId = "new-project-grant";
          return Response.json(list);
        }
        if (address.pathname !== "/v1/environment-access") return new Response(null, { status: 404 });
        const renewal = (await request.json()) as { accountId: string; workbenchId: string; grantId?: string };
        if (renewal.accountId !== "team" || renewal.workbenchId !== workbenchId || renewal.grantId !== grantId)
          return new Response(null, { status: 401 });
        return Response.json({ canPublish });
      },
    });
    const file = join(root, "account.json");
    const account = createNativeAccount({
      file,
      environment: app.deps.environmentService,
      projects: app.deps.projectService,
    });
    try {
      const managerOrigin = manager.url.origin;
      const project = await app.deps.projectService.create(folderProjectInput({ name: "Private team tools" }));
      workbenchId = project.id;
      await createNativeStore(file).save({
        managerOrigin,
        relayOrigin: managerOrigin,
        accountId: "employee",
        deviceId: (await app.deps.environmentService.get()).environmentId,
        token: "team-device-credential",
      });
      await createProjectCopyStore(file).bindTeamProject(
        { managerOrigin, accountId: "team", projectId: project.id },
        async () => true,
      );
      app.deps.accountService.canPublishProjectExtensions = account.canPublishProjectExtensions;

      const source = createTestExtensionSource({
        extensionApiMode: mode,
        root,
        installName: "team-tool",
        name: "team-tool",
        displayName: "Private team tool",
      });
      const loaded = await loadExtensionSource(source, { extensionApiMode: mode });
      const extensionId = loaded.metadata.id;
      const { instance } = await app.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        sourcePath: source,
        extensionId,
        installName: "team-tool",
        name: "team-tool",
        displayName: "Private team tool",
        manifest: loaded.manifest,
      });
      const path = `/v1/projects/${project.id}/extension-publications`;
      const post = (body: unknown) =>
        app.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const read = async () => {
        const response = await app.app.request(path);
        expect(response.status).toBe(200);
        const [record] = (await response.json()) as {
          revision: string;
          value: { revision: string; enabled: boolean } | null;
        }[];
        return record!;
      };
      const publish = (expectedRevision: string) =>
        post({ kind: "publish", instanceId: instance.id, expectedRevision });
      const initial = await read();
      expect((await publish(initial.revision)).status).toBe(403);
      expect(await read()).toEqual(initial);

      canPublish = true;
      rotateGrant = true;
      expect((await publish(initial.revision)).status).toBe(403);
      expect(await read()).toEqual(initial);
      rotateGrant = false;
      expect((await publish(initial.revision)).status).toBe(200);
      const selected = await read();
      expect(selected.value?.enabled).toBe(true);

      canPublish = false;
      expect((await post({ kind: "adopt", extensionId })).status).toBe(200);
      expect(
        (
          await post({
            kind: "rollback",
            extensionId,
            revision: selected.value!.revision,
            expectedRevision: selected.revision,
          })
        ).status,
      ).toBe(403);
      expect(
        (await post({ kind: "enabled", extensionId, enabled: false, expectedRevision: selected.revision })).status,
      ).toBe(403);
      const [adopted] = await app.deps.extensionService.listProjectExtensionInstances(project.id);
      const installed = `/v1/projects/${project.id}/extensions/${adopted!.instance.id}`;
      expect(
        (
          await app.app.request(installed, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ enabled: false }),
          })
        ).status,
      ).toBe(403);
      expect((await app.app.request(installed, { method: "DELETE" })).status).toBe(403);
      expect(await read()).toEqual(selected);
      expect(
        (await app.deps.extensionService.getProjectExtensionInstance(project.id, adopted!.instance.id))?.instance
          .enabled,
      ).toBe(true);
    } finally {
      account.close();
      await Promise.all([manager.stop(true), app.close()]);
    }
  },
  20_000,
);
