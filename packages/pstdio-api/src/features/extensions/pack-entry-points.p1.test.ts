import { expect, test } from "bun:test";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { applyProjectHarnessSelection } from "../harnesses/apply-harness-selection";
import { retryProjectExtensions, setupProjectExtensions } from "../projects/project-extension-setup";
import { syncInstalledExtensionsForProject } from "./default-extensions";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import { toExtensionEnableInput } from "./install-extension-source";
import { withPacks } from "./pack-install.fixture";
import { publishedOwner } from "./publication/catalog";

test(
  "forced pack replacement adds members to every project using its shared source",
  () =>
    withPacks(async ({ handle, createProject, publish }) => {
      const projects = [await createProject(), await createProject()];
      const inactive = await createProject();
      for (const projectId of projects) {
        const job = handle.deps.extensionInstallations.enqueue({
          installName: "alice.code",
          extensionId: "alice.code",
          displayName: "Code",
          projectId,
        });
        await handle.deps.extensionInstallations.wait(job.id);
      }
      await publish("bob.notes");
      await publish("alice.code", ["alice.common", "bob.notes"], "1.1.0");
      const install = (options: { installName?: string; force?: boolean; expectedTarget?: string }) =>
        handle.app.request(`/v1/projects/${projects[0]}/extensions/install`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ source: { kind: "catalog", name: "alice.code" }, ...options }),
        });
      const switched = await install({ installName: "another" });
      expect(switched.status).toBe(409);
      expect((await switched.json()).details.existing.switchOnly).toBe(true);
      const conflict = await install({ force: true });
      expect(conflict.status).toBe(409);
      const expectedTarget = (await conflict.json()).details.existing.expectedTarget;
      const response = await install({ force: true, expectedTarget });
      expect(response.status).toBe(201);
      for (const projectId of projects) {
        const enabled = (await handle.deps.extensionService.listProjectExtensionInstances(projectId)).filter(
          ({ instance }) => instance.enabled,
        );
        expect(
          enabled.find(({ installedSource }) => installedSource.extension_id === "alice.code")?.installedSource.version,
        ).toBe("1.1.0");
        expect(enabled.map(({ installedSource }) => installedSource.extension_id)).toContain("bob.notes");
      }
      expect(
        (await handle.deps.extensionService.listProjectExtensionInstances(inactive))
          .filter(({ instance }) => instance.enabled)
          .map(({ installedSource }) => installedSource.extension_id),
      ).not.toContain("bob.notes");
      const scoped = (projectId: string) =>
        handle.app.request(`/v1/projects/${projectId}/extensions/install`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ source: { kind: "catalog", name: "alice.planning" }, installName: "packsrc" }),
        });
      await publish("alice.planning", ["alice.common"], "1.0.0", "repo");
      expect((await scoped(projects[0]!)).status).toBe(201);
      await publish("bob.extra");
      await publish("alice.planning", ["bob.extra"], "1.1.0", "repo");
      expect((await scoped(projects[1]!)).status).toBe(201);
      const first = (await handle.deps.extensionService.listProjectExtensionInstances(projects[0]!)).filter(
        ({ instance }) => instance.enabled,
      );
      expect(
        first.find(({ installedSource }) => installedSource.extension_id === "alice.planning")?.installedSource.version,
      ).toBe("1.0.0");
      expect(first.map(({ installedSource }) => installedSource.extension_id)).not.toContain("bob.extra");
      expect(
        (await handle.deps.extensionService.listProjectExtensionInstances(projects[1]!))
          .filter(({ instance }) => instance.enabled)
          .map(({ installedSource }) => installedSource.extension_id),
      ).toContain("bob.extra");
    }),
  30_000,
);

test(
  "a recovered default pack respects a removed member",
  async () =>
    withPacks(async ({ handle, createProject }) => {
      const first = await createProject();
      const job = handle.deps.extensionInstallations.enqueue({
        installName: "alice.code",
        extensionId: "alice.code",
        displayName: "Code",
        projectId: first,
      });
      await handle.deps.extensionInstallations.wait(job.id);
      const id = await createProject(false);
      const { records } = await handle.deps.extensionStorageService.open({ owner: publishedOwner(id) });
      await records.commit({
        operationId: "remove",
        edits: [{ recordId: "alice.common", replace: { removed: true, teamPolicyRevision: "policy-1" } }],
      });
      process.env.PSTDIO_DEFAULT_EXTENSIONS = '["alice.code"]';
      await setupProjectExtensions(handle.deps, id, true, new Set(), true);
      const enabled = (await handle.deps.extensionService.listEnabledSourcesForProject(id)).map(
        ({ installedSource }) => installedSource.extension_id,
      );
      expect(enabled).toContain("alice.code");
      expect(enabled).not.toContain("alice.common");
    }),
  30000,
);

test.each(["default", "harness"])(
  "project %s selection enables a published pack's members",
  async (mode) =>
    withPacks(async ({ handle, createProject }) => {
      const first = await createProject();
      const job = handle.deps.extensionInstallations.enqueue({
        installName: "alice.code",
        extensionId: "alice.code",
        displayName: "Code",
        projectId: first,
      });
      await handle.deps.extensionInstallations.wait(job.id);
      if (mode === "default") process.env.PSTDIO_DEFAULT_EXTENSIONS = '["alice.code"]';
      const second = await createProject();
      if (mode === "harness")
        await applyProjectHarnessSelection(
          {
            ...handle.deps,
            harnessRegistry: {
              list: async () => [{ id: "alice.code.harness.agent", extensionId: "alice.code" }],
            } as never,
          },
          { projectId: second, selectedHarnessIds: ["alice.code.harness.agent"] },
        );
      const enabled = (await handle.deps.extensionService.listProjectExtensionInstances(second))
        .filter(({ instance }) => instance.enabled)
        .map(({ installedSource }) => installedSource.extension_id);
      expect(enabled).toContain("alice.code");
      expect(enabled).toContain("alice.common");
    }),
  30_000,
);

test.each(["retry", "disabled", "published disable", "unattempted", "other", "root validation failure"])(
  "default pack recovery preserves the %s choice",
  async (mode) =>
    withPacks(async ({ handle, createProject, publish, unavailable, root }) => {
      const projectId = await createProject(false);
      await publish("bob.notes");
      await publish("alice.code", ["bob.notes"]);
      const prepared = await handle.deps.extensionUpgradeService.installSource(projectId, {
        source: { kind: "catalog", name: "alice.code" },
      });
      await handle.deps.extensionService.registerInstalledSource({
        installName: prepared.installName,
        ...toExtensionEnableInput(prepared),
      });
      process.env.PSTDIO_DEFAULT_EXTENSIONS = '["alice.code"]';
      const rootValidationFails = mode === "root validation failure";
      const runtimeCatalog = handle.deps.extensionRuntimeCatalog;
      const validateResourcePrefixes = runtimeCatalog.validateResourcePrefixes;
      if (rootValidationFails) {
        runtimeCatalog.validateResourcePrefixes = async (target, source) => {
          if (source.extension_id === "alice.code") throw new Error("Pack root cannot claim its resources yet");
          await validateResourcePrefixes(target, source);
        };
      } else unavailable.add("bob.notes");
      try {
        if (mode === "unattempted")
          await syncInstalledExtensionsForProject({ extensionService: handle.deps.extensionService, projectId });
        else
          await expectRejection(setupProjectExtensions(handle.deps, projectId, false)).toThrow(
            rootValidationFails ? "Pack root cannot claim its resources yet" : "PSX is unavailable (503)",
          );
      } finally {
        runtimeCatalog.validateResourcePrefixes = validateResourcePrefixes;
      }
      const shouldRecover = mode === "retry" || mode === "unattempted" || rootValidationFails;
      const pack = (await handle.deps.extensionService.listProjectExtensionInstances(projectId)).find(
        ({ installedSource }) => installedSource.extension_id === "alice.code",
      )!;
      expect(pack.instance.enabled).toBe(false);
      if (mode === "disabled") await handle.deps.extensionService.setProjectExtensionEnabled(pack.instance.id, false);
      if (mode === "other")
        await handle.deps.extensionService.enableInstalledSourceForProject({
          ...toExtensionEnableInput(prepared),
          projectId,
          installName: "private-code",
          sourcePath: join(root, "alice.code"),
          sourceKind: "local_path",
          sourceRef: null,
          preparedRevision: undefined,
          installation: undefined,
          sourceHash: fingerprintUpgradeWorkingTree(join(root, "alice.code")),
        });
      unavailable.delete("bob.notes");
      if (mode === "published disable") {
        const { records } = await handle.deps.extensionStorageService.open({ owner: publishedOwner(projectId) });
        await records.commit({
          operationId: "shared-disable",
          edits: [{ recordId: "alice.code", replace: { revision: "a".repeat(64), enabled: false } }],
        });
      }
      expect(
        await retryProjectExtensions(handle.deps, projectId, mode === "published disable" || mode === "unattempted"),
      ).toEqual([]);
      expect(
        (await handle.deps.extensionService.getProjectExtensionInstance(projectId, pack.instance.id))?.instance.enabled,
      ).toBe(shouldRecover);
      const enabled = (await handle.deps.extensionService.listProjectExtensionInstances(projectId)).filter(
        ({ instance }) => instance.enabled,
      );
      expect(enabled.some(({ installedSource }) => installedSource.extension_id === "bob.notes")).toBe(shouldRecover);
      if (mode === "other")
        expect(
          enabled.find(({ installedSource }) => installedSource.extension_id === "alice.code")?.installedSource
            .source_path,
        ).toBe(join(root, "alice.code"));
    }),
  30_000,
);
