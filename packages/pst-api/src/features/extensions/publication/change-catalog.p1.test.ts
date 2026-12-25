import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publishedSelectionId } from "../../../services/core-records/published-extension-read";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";
import { activatePublishedSet } from "./activate";
import { openPublishedCatalog, publishedEntries } from "./catalog";
import { listPublishedChoices, readPublishedChoice } from "./catalog-access";
import { changePublishedCatalog } from "./change-catalog";
import { packExtension } from "./package";
import { PublicationChangedError } from "./types";

describeProjectApp("published changes", (setup) => {
  let app: EndpointApp;
  let root: string;
  setup((host, dir) => {
    app = host;
    root = dir;
  });
  const extensionId = "test.unrelated";
  const catalogOf = (projectId: string) => openPublishedCatalog(app.deps, projectId);
  const selection = async (projectId: string) => readPublishedChoice(await catalogOf(projectId), extensionId);
  const installed = async (projectId: string) =>
    (await app.deps.extensionService.listProjectExtensionInstances(projectId))[0]!;
  // Selects a package without running it, like a change that another device shared.
  const select = async (projectId: string, source: string) => {
    const catalog = await catalogOf(projectId);
    const asset = await catalog.assets.stage({ operationId: crypto.randomUUID(), source: await packExtension(source) });
    await catalog.select({ extensionId, revision: asset.sha256, version: "0.0.0", enabled: true }, asset);
    return asset.sha256;
  };
  const catchUp = async (projectId: string) =>
    activatePublishedSet(app.deps, projectId, publishedEntries(await listPublishedChoices(await catalogOf(projectId))));
  const publishedProject = async (name: string) => {
    const project = await app.deps.projectService.create({ name });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: name,
      name: "unrelated",
      displayName: "Unrelated",
    });
    const first = await select(project.id, source);
    await catchUp(project.id);
    return { projectId: project.id, source, first };
  };

  test("switching a published extension also applies the change on this device", async () => {
    const { projectId, source, first } = await publishedProject("switch");
    await changePublishedCatalog(app.deps, projectId, {
      kind: "enabled",
      extensionId,
      enabled: false,
      expectedRevision: (await selection(projectId)).revision,
    });
    expect((await installed(projectId)).instance.enabled).toBe(false);

    await writeFile(join(source, "new.txt"), "second revision");
    const second = await select(projectId, source);
    await catchUp(projectId);
    expect((await installed(projectId)).installedSource.loaded_revision).toBe(second);
    await changePublishedCatalog(app.deps, projectId, {
      kind: "rollback",
      extensionId,
      revision: first,
      expectedRevision: (await selection(projectId)).revision,
    });
    expect((await installed(projectId)).installedSource.loaded_revision).toBe(first);
  });

  test("a rollback that cannot run on this device is not shared", async () => {
    const { projectId, source } = await publishedProject("refused");
    await writeFile(join(source, "extension.ts"), 'throw new Error("broken revision"); export default {};');
    const broken = await select(projectId, source);
    await writeFile(join(source, "extension.ts"), "export default {};\n");
    await writeFile(join(source, "new.txt"), "working revision");
    const working = await select(projectId, source);
    await catchUp(projectId);

    await expectRejection(
      changePublishedCatalog(app.deps, projectId, {
        kind: "rollback",
        extensionId,
        revision: broken,
        expectedRevision: (await selection(projectId)).revision,
      }),
    ).toThrow("broken revision");
    expect((await selection(projectId)).selector).toEqual({ revision: working, enabled: true });
    expect((await installed(projectId)).installedSource.loaded_revision).toBe(working);
  });

  test("a rollback repairs a selection whose package is missing", async () => {
    const { projectId, first } = await publishedProject("repair");
    const catalog = await catalogOf(projectId);
    await share(projectId, { revision: "f".repeat(64), enabled: true });
    expect((await catalog.read(extensionId)).damaged).toBe(true);

    await changePublishedCatalog(app.deps, projectId, {
      kind: "rollback",
      extensionId,
      revision: first,
      expectedRevision: (await selection(projectId)).revision,
    });
    const repaired = await selection(projectId);
    expect(repaired.damaged).toBe(false);
    expect(repaired.selector).toMatchObject({ revision: first, enabled: true });
  });

  test("a change that loses the shared save returns this device to the shared set", async () => {
    const { projectId, source, first } = await publishedProject("lost");
    await writeFile(join(source, "new.txt"), "second revision");
    const second = await select(projectId, source);
    await catchUp(projectId);
    const { extensionService } = app.deps;
    let competed = false;
    const deps = {
      ...app.deps,
      extensionService: {
        ...extensionService,
        activatePublishedExtensions: async (
          plans: Parameters<typeof extensionService.activatePublishedExtensions>[0],
        ) => {
          const activated = await extensionService.activatePublishedExtensions(plans);
          if (competed) return activated;
          competed = true;
          // Another device's choice lands after this device switched and before it shares its own.
          await share(projectId, { revision: second, enabled: false });
          return activated;
        },
      },
    };

    await expectRejection(
      changePublishedCatalog(deps, projectId, {
        kind: "rollback",
        extensionId,
        revision: first,
        expectedRevision: (await selection(projectId)).revision,
      }),
    ).toThrow(PublicationChangedError);
    const current = await installed(projectId);
    expect(current.installedSource.loaded_revision).toBe(second);
    expect(current.instance.enabled).toBe(false);
  });

  // Another device's choice lands after this device switched (`switched`) and, optionally, while it
  // returns to the shared set (`returning`), before that second activation runs.
  const racingDeps = (switched: () => Promise<unknown>, returning?: () => Promise<unknown>) => {
    const { extensionService, extensionRuntimeCatalog } = app.deps;
    let activations = 0;
    let validations = 0;
    return {
      ...app.deps,
      extensionService: {
        ...extensionService,
        activatePublishedExtensions: async (
          plans: Parameters<typeof extensionService.activatePublishedExtensions>[0],
        ) => {
          const activated = await extensionService.activatePublishedExtensions(plans);
          if (++activations === 1) await switched();
          return activated;
        },
      },
      extensionRuntimeCatalog: {
        ...extensionRuntimeCatalog,
        validateResourcePrefixSet: async (
          sources: Parameters<typeof extensionRuntimeCatalog.validateResourcePrefixSet>[0],
        ) => {
          await extensionRuntimeCatalog.validateResourcePrefixSet(sources);
          if (++validations === 2) await returning?.();
        },
      },
    };
  };
  // Simulate a remote selector arriving independently of its package bytes.
  const share = async (projectId: string, value: { revision: string; enabled: boolean }) => {
    const catalog = await catalogOf(projectId);
    const operationId = crypto.randomUUID();
    if (catalog.storage === "legacy")
      return catalog.records.commit({ operationId, edits: [{ recordId: extensionId, replace: value }] });
    const records = app.deps.recordsService!.forOwner({ projectId, ownerId: "core" });
    return records.commit({
      operationId,
      edits: [
        {
          id: publishedSelectionId(extensionId),
          kind: "published-extension",
          set: { "/revision": value.revision, "/enabled": value.enabled },
        },
      ],
    });
  };

  test("a change that loses the shared save still reports the conflict when returning to the shared set fails", async () => {
    const { projectId } = await publishedProject("lost-recovery");
    // The competing choice names a package this device does not have, so returning to it fails.
    const deps = racingDeps(() => share(projectId, { revision: "f".repeat(64), enabled: true }));

    await expectRejection(
      changePublishedCatalog(deps, projectId, {
        kind: "enabled",
        extensionId,
        enabled: false,
        expectedRevision: (await selection(projectId)).revision,
      }),
    ).toThrow(PublicationChangedError);
  });

  test("returning to the shared set does not undo a newer shared choice", async () => {
    const { projectId, source, first } = await publishedProject("newer");
    await writeFile(join(source, "new.txt"), "second revision");
    const second = await select(projectId, source);
    await catchUp(projectId);
    const deps = racingDeps(
      () => share(projectId, { revision: second, enabled: false }),
      () => share(projectId, { revision: second, enabled: true }),
    );

    await expectRejection(
      changePublishedCatalog(deps, projectId, {
        kind: "rollback",
        extensionId,
        revision: first,
        expectedRevision: (await selection(projectId)).revision,
      }),
    ).toThrow(PublicationChangedError);
    const current = await installed(projectId);
    expect(current.installedSource.loaded_revision).toBe(second);
    expect(current.instance.enabled).toBe(true);
  });
});
