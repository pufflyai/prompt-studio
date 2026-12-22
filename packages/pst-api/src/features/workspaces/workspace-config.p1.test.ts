import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { describeProjectApp } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { waitForClaimSignal } from "../projects/endpoints/project-owner.fixture";
import { peer } from "../projects/endpoints/project-peer.fixture";
import { ensureWorkspaceConfig, removeWorkspaceConfig } from "./workspace-config";

describeProjectApp("workspace config ownership", (setup) => {
  let host: EndpointApp;
  let peerRoot: string;
  let repoPath: string;
  let worktreePath: string;
  let projectId: string;
  let homeId: string;
  let workspaceId: string;
  setup((handle, root) => {
    host = handle;
    peerRoot = root;
  });
  beforeEach(async () => {
    repoPath = realpathSync(mkdtempSync(join(tmpdir(), "ws-repo-")));
    worktreePath = realpathSync(mkdtempSync(join(tmpdir(), "ws-tree-")));
    projectId = (await host.deps.projectService.create({ name: "Config test" })).id;
    homeId = (
      await host.deps.workspaceService.ensureDefault({
        project_id: projectId,
        root_path: repoPath,
        name: "Project folder",
      })
    ).id;
    workspaceId = (
      await host.deps.workspaceService.createStandalone({ project_id: projectId, root_path: worktreePath })
    ).id;
  });
  afterEach(() => {
    rmSync(repoPath, { recursive: true, force: true });
    rmSync(worktreePath, { recursive: true, force: true });
  });
  const writeConfig = async (dir: string, config: Record<string, unknown>) => {
    await mkdir(join(dir, ".pstdio"), { recursive: true });
    await writeFile(join(dir, ".pstdio", "config.json"), `${JSON.stringify(config, null, 2)}\n`);
  };
  const readConfig = (dir: string) => JSON.parse(readFileSync(join(dir, ".pstdio", "config.json"), "utf8"));
  const ensure = (dir: string, id: string) => ensureWorkspaceConfig(dir, repoPath, id, projectId, host.deps);

  it("copies matching project fields into a fresh workspace config", async () => {
    await writeConfig(repoPath, { project_id: projectId, extra: "keep" });
    await ensure(worktreePath, workspaceId);
    expect(readConfig(worktreePath)).toEqual({ project_id: projectId, extra: "keep", workspace_id: workspaceId });
    expect(readFileSync(join(worktreePath, ".pstdio", ".gitignore"), "utf8")).toBe("config.json\n");
  });

  it("upgrades legacy project bindings without losing fields", async () => {
    await writeConfig(repoPath, { project_id: projectId, extra: "keep" });
    await ensure(repoPath, homeId);
    expect(readConfig(repoPath)).toEqual({ project_id: projectId, workspace_id: homeId, extra: "keep" });
  });

  it("uses the expected project identity when no source config exists", async () => {
    await ensure(worktreePath, workspaceId);
    expect(readConfig(worktreePath)).toEqual({ project_id: projectId, workspace_id: workspaceId });
  });

  it("updates a copied home binding in a new worktree and preserves its fields", async () => {
    await writeConfig(worktreePath, { project_id: projectId, workspace_id: homeId, existing: "value" });
    await ensure(worktreePath, workspaceId);
    expect(readConfig(worktreePath)).toEqual({ project_id: projectId, existing: "value", workspace_id: workspaceId });
  });

  it("takes the folder back from a removed workspace of the project", async () => {
    const removed = await host.deps.workspaceService.createStandalone({ project_id: projectId });
    await host.deps.workspaceService.softDelete(removed.id);
    await writeConfig(repoPath, { project_id: projectId, workspace_id: removed.id, extra: "keep" });
    await ensure(repoPath, homeId);
    expect(readConfig(repoPath)).toEqual({ project_id: projectId, workspace_id: homeId, extra: "keep" });
  });

  it("names the other project when the folder belongs to it", async () => {
    await writeConfig(repoPath, { project_id: "other-project", workspace_id: "other-workspace" });
    await expectRejection(ensure(repoPath, homeId)).toThrow("other-project");
  });

  it("keeps a project-only config that another workspace of the project owns through an alias", async () => {
    const alias = `${worktreePath}-alias`;
    await symlink(worktreePath, alias);
    await host.deps.workspaceService.createStandalone({ project_id: projectId, root_path: alias });
    await writeConfig(worktreePath, { project_id: projectId });
    const error = await ensure(worktreePath, workspaceId).catch((reason: Error) => reason);
    rmSync(alias, { force: true });
    expect(error?.message).not.toContain("undefined");
    expect(readConfig(worktreePath)).toEqual({ project_id: projectId });
  });

  it("allows only one owner when independent hosts race for an empty folder", async () => {
    const other = peer(peerRoot, { kind: "claim-workspace", path: worktreePath });
    try {
      await Promise.race([waitForClaimSignal(peerRoot, "ready"), other]);
      await Bun.write(join(peerRoot, "start"), "start");
      const [local, remote] = await Promise.allSettled([ensure(worktreePath, workspaceId), other]);
      if (remote.status === "rejected") throw remote.reason;
      const claim = remote.value;
      expect([local.status, claim.status].sort()).toEqual(["fulfilled", "rejected"]);
      const winner =
        local.status === "fulfilled"
          ? { project_id: projectId, workspace_id: workspaceId }
          : { project_id: claim.project_id, workspace_id: claim.workspace_id };
      expect(readConfig(worktreePath)).toEqual(winner);
    } finally {
      await other;
    }
  }, 30000);

  it("leaves malformed configs untouched during setup and deletion", async () => {
    await mkdir(join(repoPath, ".pstdio"), { recursive: true });
    const path = join(repoPath, ".pstdio/config.json");
    await writeFile(path, "user content");
    await expectRejection(ensure(repoPath, homeId)).toThrow("config");
    await removeWorkspaceConfig(repoPath, projectId, homeId);
    expect(readFileSync(path, "utf8")).toBe("user content");
  });

  it("keeps matching bindings byte-for-byte during retry", async () => {
    await mkdir(join(repoPath, ".pstdio"), { recursive: true });
    const path = join(repoPath, ".pstdio/config.json");
    const content = JSON.stringify({ project_id: projectId, workspace_id: homeId, custom: "keep" });
    await writeFile(path, content);
    await ensure(repoPath, homeId);
    expect(readFileSync(path, "utf8")).toBe(content);
  });
});
