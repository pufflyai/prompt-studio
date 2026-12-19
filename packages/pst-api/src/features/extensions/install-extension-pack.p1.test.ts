import { expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { expectRejection } from "../../test-utils/expect-rejection";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import { withPacks } from "./pack-install.fixture";

test("a pack cannot silently enable an attached disabled local provider", () =>
  withPacks(async ({ handle, createProject, root }) => {
    const projectId = await createProject();
    const { extensionService, extensionInstallations } = handle.deps;
    const local = await extensionService.enableInstalledSourceForProject({
      projectId,
      extensionId: "alice.common",
      installName: "my-common",
      displayName: "Private Common",
      name: "common",
      sourcePath: join(root, "alice.common"),
      sourceKind: "local_path",
      manifest: {},
    });
    await extensionService.setProjectExtensionEnabled(local.instance.id, false);
    const job = extensionInstallations.enqueue({ projectId, installName: "alice.code", displayName: "Code" });
    await expectRejection(extensionInstallations.wait(job.id)).toThrow("Choose a source");
    expect((await extensionService.getProjectExtensionInstance(projectId, local.instance.id))?.instance.enabled).toBe(
      false,
    );
  }));

test("concurrent pack selections install shared members once", () =>
  withPacks(async ({ handle, createProject }) => {
    const projectId = await createProject();
    const jobs = ["alice.code", "alice.planning"].map((id) =>
      handle.deps.extensionInstallations.enqueue({ installName: id, extensionId: id, displayName: id, projectId }),
    );
    const results = await Promise.allSettled(jobs.map((job) => handle.deps.extensionInstallations.wait(job.id)));
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(projectId);
    expect(instances.filter(({ installedSource }) => installedSource.extension_id === "alice.common")).toHaveLength(1);
  }));

test("enabling an installed pack in another project installs its members there", () =>
  withPacks(async ({ handle, createProject }) => {
    const first = await createProject();
    const job = handle.deps.extensionInstallations.enqueue({
      installName: "alice.code",
      extensionId: "alice.code",
      displayName: "Code",
      projectId: first,
    });
    await handle.deps.extensionInstallations.wait(job.id);
    const source = (await handle.deps.extensionService.getInstalledSource("alice.code"))!;
    const second = await createProject();
    const response = await handle.app.request(
      `/v1/projects/${second}/extensions/installed/${source.install_name}/enable`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: source.display_name,
          extensionId: source.extension_id,
          manifest: source.manifest_json,
          name: "code",
          sourceKind: source.source_kind,
          sourcePath: source.source_path,
          sourceRef: source.source_ref,
          sourceHash: source.source_hash,
          version: source.version,
        }),
      },
    );
    expect(response.status).toBe(200);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(second))
        .filter(({ instance }) => instance.enabled)
        .map(({ installedSource }) => installedSource.extension_id),
    ).toContain("alice.common");
  }));

test("the Extensions enable toggle installs a pack's members in the selected project", () =>
  withPacks(async ({ handle, createProject }) => {
    const first = await createProject();
    const job = handle.deps.extensionInstallations.enqueue({
      installName: "alice.code",
      extensionId: "alice.code",
      displayName: "Code",
      projectId: first,
    });
    await handle.deps.extensionInstallations.wait(job.id);
    const second = await createProject();
    const pack = (await handle.deps.extensionService.listProjectExtensionInstances(second)).find(
      ({ installedSource }) => installedSource.extension_id === "alice.code",
    )!;
    expect(pack.instance.enabled).toBe(false);
    const response = await handle.app.request(`/v1/projects/${second}/extensions/${pack.instance.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    expect(response.status).toBe(200);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(second)).find(
        ({ installedSource }) => installedSource.extension_id === "alice.common",
      )?.instance.enabled,
    ).toBe(true);
  }));

test.each([false, true])(
  "reviewed pack adoption installs members before switching providers (member failure: %s)",
  async (failMember) =>
    withPacks(async ({ handle, createProject, root, publish, unavailable }) => {
      await publish("bob.notes");
      await publish("alice.code", ["alice.common", "bob.notes"]);
      const primary = await createProject();
      const secondary = await createProject();
      const folder = join(root, "private-code");
      await mkdir(folder);
      const manifest = {
        name: "code",
        publisher: "alice",
        version: "0.9.0",
        main: "extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
        extensionPack: ["alice.common"],
      };
      await Bun.write(join(folder, "package.json"), JSON.stringify(manifest));
      await Bun.write(join(folder, "extension.ts"), "export default {};");
      await Bun.write(join(folder, "private-note.txt"), "private draft");
      for (const args of [
        ["init", "-b", "local"],
        ["add", "."],
        ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Private pack"],
      ])
        expect(Bun.spawnSync(["git", ...args], { cwd: folder }).exitCode).toBe(0);
      const originalHead = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: folder }).stdout.toString().trim();
      const service = handle.deps.extensionService;
      const register = (projectId: string) =>
        service.enableInstalledSourceForProject({
          projectId,
          installName: "private-code",
          extensionId: "alice.code",
          displayName: "Private Code",
          name: "code",
          manifest,
          version: "0.9.0",
          sourceKind: "local_path",
          sourcePath: folder,
          sourceRef: null,
          sourceHash: fingerprintUpgradeWorkingTree(folder, { ignoreGit: true }),
        });
      const local = await register(primary);
      const other = await register(secondary);
      const path = `/v1/projects/${primary}/extensions/${local.instance.id}/upgrade-review`;
      const post = (body: unknown) =>
        handle.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const begun = await post({ action: "begin" });
      expect(begun.status).toBe(200);
      let { review } = (await begun.json()) as {
        review: { id: string; revision: string; separateLocalProvider: boolean };
      };
      expect(review.separateLocalProvider).toBe(true);
      const apply = () =>
        post({ action: "apply", id: review.id, revision: review.revision, resolutions: [], usePublished: true });
      const enabled = async (projectId: string) =>
        (await service.listProjectExtensionInstances(projectId)).filter(({ instance }) => instance.enabled);
      let retainedMember: string | undefined;
      const data = join(root, primary, ".pstdio", "extension-storage", "alice.common", "kept.txt");
      if (failMember) {
        unavailable.add("bob.notes");
        const failed = await apply();
        expect(failed.status).toBeGreaterThanOrEqual(400);
        expect((await service.getProjectExtensionInstance(primary, local.instance.id))?.instance.enabled).toBe(true);
        expect(
          (await enabled(primary)).some(({ installedSource }) => installedSource.extension_id === "bob.notes"),
        ).toBe(false);
        retainedMember = (await enabled(primary)).find(
          ({ installedSource }) => installedSource.extension_id === "alice.common",
        )?.instance.id;
        expect(retainedMember).toBeDefined();
        await mkdir(join(data, ".."), { recursive: true });
        await Bun.write(data, "completed member data");
        expect(
          (await service.listProjectExtensionInstances(primary)).some(({ installedSource }) =>
            installedSource.install_name.startsWith(`published-${review.id}`),
          ),
        ).toBe(false);
        unavailable.delete("bob.notes");
        const resumed = await post({ action: "begin" });
        const next = (await resumed.json()) as { review: typeof review };
        expect(next.review.id).toBe(review.id);
        review = next.review;
      }
      const applied = await apply();
      expect(applied.status).toBe(200);
      const selected = await enabled(primary);
      expect(selected.map(({ installedSource }) => installedSource.extension_id)).toContain("bob.notes");
      expect(selected.map(({ installedSource }) => installedSource.extension_id)).toContain("alice.common");
      expect(
        selected.find(({ installedSource }) => installedSource.extension_id === "alice.code")?.installedSource.version,
      ).toBe("1.0.0");
      expect((await service.getProjectExtensionInstance(primary, local.instance.id))?.instance.enabled).toBe(false);
      expect((await service.getProjectExtensionInstance(secondary, other.instance.id))?.instance.enabled).toBe(true);
      expect((await enabled(secondary)).map(({ installedSource }) => installedSource.extension_id)).not.toContain(
        "bob.notes",
      );
      expect(await Bun.file(join(folder, "private-note.txt")).text()).toBe("private draft");
      expect(Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: folder }).stdout.toString().trim()).toBe(originalHead);
      expect((await Bun.file(join(folder, "package.json")).json()).version).toBe("0.9.0");
      if (retainedMember) {
        expect(
          selected.find(({ installedSource }) => installedSource.extension_id === "alice.common")?.instance.id,
        ).toBe(retainedMember);
        expect(await Bun.file(data).text()).toBe("completed member data");
      }
    }),
  30_000,
);
