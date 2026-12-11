import { expect, test } from "bun:test";
import { applyProjectHarnessSelection } from "../harnesses/apply-harness-selection";
import { withPacks } from "./pack-install.fixture";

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
      const response = await handle.app.request(`/v1/projects/${projects[0]}/extensions/install`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: { kind: "catalog", name: "alice.code" }, force: true }),
      });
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
    }),
  30_000,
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
