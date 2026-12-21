import { expect } from "bun:test";
import { AlwaysEnabledExtensionError } from "../features/extensions/always-on-extensions";
import { expectRejection } from "../test-utils/expect-rejection";
import { createExtensionService } from "./extension-service";
import { testExtensionServices } from "./extension-services.test-fixture";

testExtensionServices(
  "team policy protects a required tool from disable, removal and provider replacement",
  async (deps) => {
    const { projectService, extensionInstancesService: instances, installedExtensionSourcesService: sources } = deps;
    const project = await projectService.create({ name: "Team project" });
    const personal = await projectService.create({ name: "Personal project" });
    let required = false;
    const service = createExtensionService({
      ...deps,
      isProjectExtensionManaged: async (projectId, extensionId) =>
        required && projectId === project.id && extensionId === "example.tools",
    });
    const source = {
      extensionId: "example.tools",
      installName: "tools",
      name: "tools",
      displayName: "Tools",
      manifest: {},
      sourcePath: "/managed-extension-test/tools",
      sourceHash: "original",
    };
    const installed = await service.enableInstalledSourceForProject({ ...source, projectId: project.id });
    const personalInstance = await service.enableInstalledSourceForProject({ ...source, projectId: personal.id });
    const alternate = await service.registerInstalledSource({
      ...source,
      installName: "replacement",
      sourcePath: "/managed-extension-test/replacement",
    });
    const alternateInstance = await instances.create({
      installed_extension_id: alternate.id,
      scope_id: project.id,
      scope_type: "project",
      enabled: false,
    });
    required = true;

    await expectRejection(service.removeProjectExtensionInstance(installed.instance.id)).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );
    await expectRejection(service.setProjectExtensionEnabled(installed.instance.id, false)).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );
    await expectRejection(
      service.uninstallProjectExtension({ projectId: project.id, instanceId: installed.instance.id }),
    ).toBeInstanceOf(AlwaysEnabledExtensionError);
    await expectRejection(service.setProjectExtensionEnabled(alternateInstance.id, true)).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );
    await expectRejection(
      service.enableInstalledSourceForProject({
        ...source,
        projectId: project.id,
        installName: "new-copy",
        sourcePath: "/managed-extension-test/new-copy",
      }),
    ).toBeInstanceOf(AlwaysEnabledExtensionError);
    expect(await sources.getByInstallName("new-copy")).toBeNull();
    expect((await instances.get(installed.instance.id))?.enabled).toBe(true);
    expect((await instances.get(alternateInstance.id))?.enabled).toBe(false);
    expect(await instances.hasProjectDefaultChoice(project.id, source.extensionId)).toBe(false);
    expect(await service.adoptDefaultSourceForProject(project.id, alternate.id)).toBeNull();
    await expectRejection(service.registerInstalledSource({ ...source, sourceHash: "substitute" })).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );
    expect((await sources.get(installed.installedSource.id))?.source_hash).toBe("original");
    await expectRejection(
      service.uninstallProjectExtension({ projectId: personal.id, instanceId: personalInstance.instance.id }),
    ).toBeInstanceOf(AlwaysEnabledExtensionError);
    await expectRejection(service.reloadInstalledSourceBySourcePath(source.sourcePath)).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );

    // A shared source cannot be changed through a personal project's upgrade either.
    await expectRejection(service.assertInstalledSourceChoice(installed.installedSource.id)).toBeInstanceOf(
      AlwaysEnabledExtensionError,
    );
    expect((await service.setProjectExtensionEnabled(personalInstance.instance.id, false))?.enabled).toBe(false);

    // Removing the requirement keeps the installation and restores ordinary controls.
    required = false;
    await service.assertInstalledSourceChoice(installed.installedSource.id);
    expect((await service.setProjectExtensionEnabled(installed.instance.id, false))?.enabled).toBe(false);
    expect(await sources.get(installed.installedSource.id)).not.toBeNull();
    await service.removeProjectExtensionInstance(installed.instance.id);
    expect(await instances.get(installed.instance.id)).toBeNull();
  },
);
