import { expect, test } from "bun:test";
import { join } from "node:path";
import { createExtensionInstallations } from "../../services/extension-installations";
import { runStartupTasks } from "../../startup";
import { expectRejection } from "../../test-utils/expect-rejection";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { withPacks } from "./pack-install.fixture";

test("only Onboarding's four historical harness names can omit a publisher", async () => {
  const jobs = createExtensionInstallations({ installCatalog: async () => {} });
  const names = ["harness-codex", "harness-claude-code", "harness-open-code", "harness-pi"];
  await expectRejection(enqueueCatalogExtensions(jobs, names, "project", "example.caller")).toThrow(
    "publisher-qualified",
  );
  await expectRejection(enqueueCatalogExtensions(jobs, ["harness-another"], "project", "pstdio.onboarding")).toThrow(
    "publisher-qualified",
  );
  await enqueueCatalogExtensions(jobs, names, "project", "pstdio.onboarding");
  expect(jobs.list().map((job) => job.extensionId)).toEqual(names.map((name) => `pstdio.${name}`));
  await jobs.dispose();
});

test("new projects preserve a historical Git starter without adopting it or overwriting local edits", () =>
  withPacks(async ({ handle, root, createProject, publish }) => {
    const { deps } = handle;
    await publish("pstdio.skills");
    await publish("pstdio.onboarding");
    const path = join(root, "home/extensions/pstdio-skills");
    writeExtension(path, "skills", "user");
    const note = join(path, "local-note");
    await Bun.write(note, "private work");
    const ref = `https://github.com/acme/skills@${"a".repeat(40)}#.`;
    await deps.extensionService.registerInstalledSource({
      installName: "pstdio-skills",
      name: "skills",
      extensionId: "pstdio.skills",
      displayName: "Skills",
      sourceKind: "git",
      sourcePath: path,
      sourceRef: ref,
      manifest: {},
      version: "1.0.0",
    });
    const projectId = await createProject(false);
    process.env.PSTDIO_DEFAULT_EXTENSIONS = '["pstdio.skills","pstdio.onboarding"]';
    await setupProjectExtensions(deps, projectId, true);
    expect(await Bun.file(note).text()).toBe("private work");
    const records = await deps.extensionService.listProjectExtensionInstances(projectId);
    expect(records.find((r) => r.installedSource.extension_id === "pstdio.skills")).toMatchObject({
      instance: { enabled: false },
      installedSource: { source_kind: "git", source_ref: ref, source_path: path },
    });
    const verified = records.find((r) => r.installedSource.extension_id === "pstdio.onboarding")!;
    expect(verified.instance.enabled).toBe(true);
    await Bun.write(join(verified.installedSource.source_path, "private.txt"), "local edits");
    const peer = await createProject(false);
    await setupProjectExtensions(deps, peer, true);
    expect((await deps.extensionService.listProjectExtensionInstances(peer)).filter((r) => r.instance.enabled)).toEqual(
      [],
    );
  }));

test.each(["missing", "private"])("a %s Workspaces copy does not suppress recovery for legacy Git worktrees", (kind) =>
  withPacks(async ({ handle, root, createProject, publish }) => {
    const { deps } = handle;
    const projectId = await createProject(false);
    await deps.workspaceService.create({
      project_id: projectId,
      shorthand_base: "OLD",
      provider_id: "pstdio.worktree",
      branch: "kept",
      provider_state: "provider_missing",
    });
    const sourcePath = join(root, "home/extensions/workspaces");
    const privatePath = join(root, "home/extensions/private-copy");
    if (kind === "private") writeExtension(privatePath, "workspaces", "user");
    await deps.extensionService.registerInstalledSource({
      installName: kind === "private" ? "private-copy" : "workspaces",
      name: "workspaces",
      extensionId: "pstdio.workspaces",
      displayName: "Workspaces",
      sourceKind: kind === "private" ? "git" : "registry",
      sourcePath: kind === "private" ? privatePath : sourcePath,
      manifest: {},
      version: "0.1.0",
    });
    await publish("pstdio.workspaces");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source: "pstdio.workspaces", installName: "workspaces" },
    ]);
    const background: Promise<void>[] = [];
    await runStartupTasks(deps, undefined, { onBackgroundTask: (task) => background.push(task) });
    await Promise.all(background);
    if (kind === "private") expect(await Bun.file(join(privatePath, "package.json")).exists()).toBe(true);
    expect(await Bun.file(join(sourcePath, "package.json")).json()).toMatchObject({
      name: "workspaces",
      version: "1.0.0",
    });
  }));
