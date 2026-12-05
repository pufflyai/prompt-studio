import { test as baseTest, expect } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeRecoverySupported } from "../../services/project-recovery/native-recovery.fixture";
import { startFolderRecovery } from "../../services/relay/folder-recovery";
import { createTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { documentPeer } from "../extensions/publication/document-peer.fixture";
import { prepareChosenProjectFolder } from "./chosen-project-folder";
import { openProject } from "./open-project";

const test = baseTest.skipIf(!nativeRecoverySupported);

const until = async (condition: () => boolean | Promise<boolean>) => {
  const end = Date.now() + 15_000;
  while (!(await condition()) && Date.now() < end) await Bun.sleep(20);
  expect(await condition()).toBe(true);
};

test("a project downloaded on a new device restores another device's folder copy into the chosen folder", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chosen-folder-")));
  const source = await createTestApp();
  const destination = await createTestApp();
  const peer = documentPeer();
  const controller = new AbortController();
  const owners: ReturnType<typeof startFolderRecovery>[] = [];
  try {
    const folder = join(root, "laptop");
    await mkdir(join(folder, "src"), { recursive: true });
    await writeFile(join(folder, "src/notes.md"), "saved without a commit");
    await writeFile(join(folder, ".pstignore"), "");
    const project = await source.deps.projectService.create({ name: "Chosen folder" });
    const laptopFolder = await source.deps.workspaceService.ensureDefault({
      project_id: project.id,
      root_path: folder,
      name: "Folder",
    });
    // Every set-up folder names its device's workspace; the copy carries the source device's config.
    await mkdir(join(folder, ".pstdio"), { recursive: true });
    await writeFile(
      join(folder, ".pstdio/config.json"),
      JSON.stringify({ project_id: project.id, workspace_id: laptopFolder.id }),
    );
    await destination.deps.projectService.create({ id: project.id, name: project.name });
    await destination.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" });
    const start = (app: typeof source, environmentId: string) => {
      const owner = startFolderRecovery({
        deps: app.deps,
        config: {
          accountId: "alice",
          workbenchId: project.id,
          managerOrigin: peer.origin,
          relayOrigin: peer.origin,
          renewalGrant: "grant",
          environmentId,
        },
        signal: controller.signal,
        access: async () => ({ token: environmentId, expiresAt: new Date(Date.now() + 60_000).toISOString() }),
        schedule: { quietMs: 20, gapMs: 0 },
      });
      owners.push(owner);
      return owner;
    };
    start(source, "laptop");
    const desktop = start(destination, "desktop");
    destination.deps.accountService.folderRecovery = async () => desktop;
    await until(async () => (await desktop.sources()).some((copy) => copy.deviceId === "laptop" && copy.available));

    // The parent of the chosen folder does not exist yet, as with a first `~/Projects/<name>`.
    const chosen = join(root, "Projects", "chosen");
    await prepareChosenProjectFolder(destination.deps, project.id, chosen);

    expect(await readFile(join(chosen, "src/notes.md"), "utf8")).toBe("saved without a commit");
    const home = await destination.deps.workspaceService.getDefault(project.id);
    expect({ root: home?.root_path, error: home?.setup_error ?? null }).toEqual({ root: chosen, error: null });
    // The restored folder now names this device's workspace instead of the source device's.
    expect(JSON.parse(await readFile(join(chosen, ".pstdio/config.json"), "utf8")).workspace_id).toBe(home?.id);
    // Opening keeps the chosen folder instead of creating a managed one.
    expect((await openProject(destination.deps, project.id)).root_path).toBe(chosen);
  } finally {
    controller.abort();
    await Promise.all(owners.map((owner) => owner.done));
    peer.close();
    await source.close();
    await destination.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("without a folder copy or git remote, the chosen folder starts empty; an existing folder is refused", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chosen-empty-folder-")));
  const app = await createTestApp();
  try {
    const project = await app.deps.projectService.create({ name: "No copy" });
    await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" });
    const owner = {
      status: async () => ({ downloaded: true }),
      sources: async () => [],
    } as unknown as Awaited<ReturnType<typeof app.deps.accountService.folderRecovery>>;
    app.deps.accountService.folderRecovery = async () => owner;

    const existing = join(root, "existing");
    await mkdir(existing);
    await expectRejection(prepareChosenProjectFolder(app.deps, project.id, existing)).toThrow(
      "This folder already exists. Choose a new folder.",
    );
    expect((await app.deps.workspaceService.getDefault(project.id))?.root_path ?? null).toBeNull();

    const chosen = join(root, "new", "project");
    await prepareChosenProjectFolder(app.deps, project.id, chosen);
    expect((await app.deps.workspaceService.getDefault(project.id))?.root_path).toBe(chosen);
    expect((await readdir(chosen)).filter((name) => name !== ".pstdio")).toEqual([]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("a copy list that never arrives fails with a retryable message instead of creating an empty folder", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chosen-wait-folder-")));
  const app = await createTestApp();
  try {
    const project = await app.deps.projectService.create({ name: "Waiting" });
    await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" });
    const owner = { status: async () => ({ downloaded: false }) } as unknown as Awaited<
      ReturnType<typeof app.deps.accountService.folderRecovery>
    >;
    app.deps.accountService.folderRecovery = async () => owner;
    const chosen = join(root, "project");
    await expectRejection(prepareChosenProjectFolder(app.deps, project.id, chosen, { copyListTimeoutMs: 50 })).toThrow(
      "Cloud has not listed this project's folder copies yet.",
    );
    expect(await Bun.file(chosen).exists()).toBe(false);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
