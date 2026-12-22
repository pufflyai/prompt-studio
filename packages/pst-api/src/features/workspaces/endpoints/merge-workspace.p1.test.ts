import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { git } from "pst-wt";
import { enableGitWorkspaceProvider } from "../../../test-utils/git-workspace-provider.fixture";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { legacyStorage } from "../../legacy-storage";
import { mergeWorkspaceCommit } from "../workspace-merge-git";
import { workspaceMergeSnapshotSchema } from "../workspace-merge-receipts";
import { defaultWorkspaceProviderRuntime } from "../workspace-provider-runtime";

let root: string;
let handle: EndpointApp;
let storageRoot: string;
const post = (path: string, body: unknown) =>
  handle.app.request(`/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const newWorkspace = async (name: string) => {
  const repo = join(root, name);
  await mkdir(repo);
  await git(repo, ["init", "--initial-branch=main"]);
  await git(repo, ["config", "user.name", "Merge workspace test"]);
  await git(repo, ["config", "user.email", "merge-test@example.test"]);
  await git(repo, ["config", "core.autocrlf", "false"]);
  await writeFile(join(repo, "file.txt"), "base\n");
  await git(repo, ["add", "file.txt"]);
  await git(repo, ["commit", "-m", "Initial commit"]);

  const projectResponse = await post("/projects", {
    initial_workspace: { provider_id: "pstdio.root", params: { path: repo } },
  });
  expect(projectResponse.status).toBe(201);
  const project = await projectResponse.json();
  await enableGitWorkspaceProvider(handle, project.id);

  const workspaceResponse = await post("/workspaces", { project_id: project.id, provider_id: "pstdio.worktree" });
  expect(workspaceResponse.status).toBe(201);
  const workspace = (await workspaceResponse.json()) as { id: string; branch: string; root_path: string };
  if (await git(repo, ["status", "--porcelain"])) {
    await git(repo, ["add", "-A"]);
    await git(repo, ["commit", "-m", "Set up the Prompt Studio checkout"]);
  }
  return { repo, workspace, projectId: project.id as string };
};

const enableMergeObserver = async (projectId: string) => {
  const sourcePath = join(root, projectId, "merge-observer");
  await mkdir(sourcePath, { recursive: true });
  const recordsMode = handle.deps.extensionApiMode.storage === "records";
  const saveDelivery = recordsMode
    ? `const { records } = ctx.storage;
      const first = await records.get("first");
      const id = first ? "replayed" : "first";
      await records.commit({
        operationId: records.ids.create(),
        edits: [{ id, kind: "delivery", replace: received }],
      });
      if (!first) throw new Error("Delivery interrupted");`
    : `const deliveries = ctx.storage.collection("deliveries");
      if (await deliveries.createIfAbsent("first", received)) throw new Error("Delivery interrupted");
      await deliveries.put("replayed", received);`;
  const manifest = {
    name: "merge-observer",
    publisher: "test",
    version: "1.0.0",
    main: "./extension.ts",
    engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
  };
  await writeFile(join(sourcePath, "package.json"), JSON.stringify(manifest));
  await writeFile(
    join(sourcePath, "extension.ts"),
    `export default { ${recordsMode ? "storage:{kinds:{delivery:{}}}," : ""} hooks: [{
    id: "capture", ref: { kind: "hook", id: "capture" },
    event: { extensionId: "pstdio", kind: "event", id: "git.merged" },
    async run(ctx, { workspace, commitSha, sourceCommitSha, anchors, repoPath, worktreePath }) {
      const received = { commitSha, sourceCommitSha, anchors, repoPath, worktreePath, workspaceId: workspace.id, mounted: !!ctx.workspaceFiles };
      ${saveDelivery}
    }
  }] };`,
  );
  const response = await post(`/projects/${projectId}/extensions/installed/merge-observer/enable`, {
    name: manifest.name,
    displayName: "Merge observer",
    extensionId: "test.merge-observer",
    manifest,
    sourcePath,
    sourceHash: null,
    sourceKind: "local_path",
    sourceRef: null,
    version: manifest.version,
  });
  expect(response.status).toBe(200);

  if (recordsMode) {
    const records = handle.deps.recordsService!.forOwner({ projectId, ownerId: "test.merge-observer" });
    return async (id: string) => (await records.get(id))?.value;
  }
  const sources = await handle.deps.extensionService.listEnabledSourcesForProject(projectId);
  const observer = sources.find((source) => source.installedSource.extension_id === "test.merge-observer")!;
  return async (id: string) =>
    (
      await legacyStorage(handle.deps).getCollectionItem(
        {
          extension_instance_id: observer.instance.id,
          scope_type: "project",
          scope_id: projectId,
          collection: "deliveries",
        },
        id,
      )
    )?.value_json;
};

const verifyConfiguredCleanup = async (hook?: "traditional" | "named") => {
  const name = hook ?? "no-hook";
  const { repo, workspace } = await newWorkspace(`host-configured-merge-cleanup-${name}`);
  const xdg = join(root, "merge-config", name);
  const surroundingSpace = process.platform === "win32" ? "" : " ";
  const excludes = join(xdg, "git", ` ignore${surroundingSpace}`);
  const hooks = join(xdg, "git", ` hooks${surroundingSpace}`);
  await mkdir(hooks, { recursive: true });
  await writeFile(excludes, ".pstdio/config.json\n");
  const configPath = (path: string) => path.replaceAll("\\", "/");
  const hookPath = join(hooks, "reference-transaction");
  const config = hook === "named" ? join(xdg, "gitconfig") : join(xdg, "git", "config");
  const hookConfig =
    hook === "named"
      ? `[hook "ref-check"]\n event = reference-transaction\n command = ${JSON.stringify(`"${configPath(hookPath)}"`)}\n`
      : ` hooksPath = "${configPath(hooks)}"\n`;
  await writeFile(config, `[core]\n excludesFile = "${configPath(excludes)}"\n${hookConfig}`);
  if (hook)
    await writeFile(
      hookPath,
      `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  case "$new" in *[!0]*) continue ;; esac
  [ "$ref" != "refs/heads/${workspace.branch}" ] || exit 1
done
`,
      { mode: 0o755 },
    );
  const selector = hook === "named" ? "GIT_CONFIG_GLOBAL" : "XDG_CONFIG_HOME";
  const previous = process.env[selector];
  process.env[selector] = hook === "named" ? config : xdg;
  try {
    await rm(join(workspace.root_path, ".pstdio", ".gitignore"));
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
      sourceSha,
      cleanup: hook
        ? { status: "failed", error: expect.stringContaining("branch cleanup did not complete") }
        : { status: "succeeded" },
    });
    expect(existsSync(workspace.root_path)).toBe(false);
    expect(await git(repo, ["branch", "--list", workspace.branch])).toBe(hook ? workspace.branch : "");
  } finally {
    if (previous === undefined) delete process.env[selector];
    else process.env[selector] = previous;
  }
};

const registerProviderCleanup = () => {
  test("retains the checkout when its provider cannot perform guarded merge cleanup", async () => {
    const { repo, workspace } = await newWorkspace("legacy-merge-cleanup");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const find = defaultWorkspaceProviderRuntime.find;
    defaultWorkspaceProviderRuntime.find = async (deps, input) => {
      const handle = await find(deps, input);
      if (!handle || input.workspaceId !== workspace.id) return handle;
      return { ...handle, provider: { ...handle.provider, removeMergedCheckout: undefined } };
    };
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        commitSha: await git(repo, ["rev-parse", "HEAD"]),
        sourceSha,
        cleanup: { status: "failed", error: expect.stringContaining("guarded merge cleanup") },
        event: { status: "succeeded" },
      });
      expect(await readFile(join(workspace.root_path, "file.txt"), "utf8")).toBe("merge this\n");
      expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
      expect((await handle.deps.workspaceService.get(workspace.id))?.provider_state).toBe("ready");
    } finally {
      defaultWorkspaceProviderRuntime.find = find;
    }
  });

  test("honors host-configured ignores during provider cleanup", () => verifyConfiguredCleanup());
  test("honors a host-configured traditional ref hook during provider cleanup", () =>
    verifyConfiguredCleanup("traditional"));

  const namedHooks = spawnSync(
    "git",
    [
      "-c",
      "hook.probe.event=reference-transaction",
      "-c",
      "hook.probe.command=true",
      "hook",
      "list",
      "reference-transaction",
    ],
    { stdio: "ignore" },
  );
  test.skipIf(namedHooks.status !== 0)("honors a host-configured named ref hook during provider cleanup", () =>
    verifyConfiguredCleanup("named"),
  );

  test("retains the checkout when command-scoped Git policy cannot be delegated", async () => {
    const { repo, workspace } = await newWorkspace("command-scoped-git-policy");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const settings = {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: join(repo, ".git", "hooks"),
    };
    const names = Object.keys(settings);
    const previous = names.map((name) => process.env[name]);
    Object.assign(process.env, settings);
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        commitSha: await git(repo, ["rev-parse", "HEAD"]),
        sourceSha,
        cleanup: { status: "failed", error: expect.stringContaining("command-scoped settings") },
        event: { status: "succeeded" },
      });
      expect(await readFile(join(workspace.root_path, "file.txt"), "utf8")).toBe("merge this\n");
      expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
    } finally {
      for (const [index, name] of names.entries()) {
        const value = previous[index];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
};
const registerMergeReplay = () => {
  test("commits the exact workspace revision and keeps it available when cleanup fails", async () => {
    const { repo, workspace } = await newWorkspace("committed-merge");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "draft.txt"), "uncommitted draft");

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect({ status: response.status, body: await response.json() }).toMatchObject({
      status: 200,
      body: {
        sourceSha,
        commitSha: await git(repo, ["rev-parse", "HEAD"]),
        cleanup: { status: "failed", error: "The workspace has uncommitted changes." },
        event: { status: "succeeded" },
      },
    });
    expect(await readFile(join(repo, "file.txt"), "utf8")).toBe("merge this\n");
    expect(await readFile(join(workspace.root_path, "draft.txt"), "utf8")).toBe("uncommitted draft");
  });

  test.each([
    "",
    "--no-edit",
  ])("clears a failed squash without changing the existing target commit (%s)", async (options) => {
    const { repo, workspace } = await newWorkspace(options ? "conflicting-native-merge" : "conflicting-merge");
    if (options) await git(repo, ["config", "branch.main.mergeOptions", options]);
    for (const [cwd, contents] of [
      [repo, "target\n"],
      [workspace.root_path, "workspace\n"],
    ]) {
      await writeFile(join(cwd!, "file.txt"), contents!);
      await git(cwd!, ["add", "file.txt"]);
      await git(cwd!, ["commit", "-m", "Change the same line"]);
    }
    const startingHead = await git(repo, ["rev-parse", "HEAD"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Merge conflict" });
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(startingHead);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
  });

  test("replays the recorded merge after workspace cleanup and a later target commit", async () => {
    const { repo, workspace, projectId } = await newWorkspace("merge-replay");
    const deliveries = await enableMergeObserver(projectId);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const merged = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });
    const receipt = await merged.json();
    expect(receipt).toMatchObject({
      sourceSha,
      cleanup: { status: "succeeded" },
      event: { status: "failed", error: expect.stringContaining("Delivery interrupted") },
    });

    await writeFile(join(repo, "later.txt"), "unrelated change");
    await git(repo, ["add", "later.txt"]);
    const mergeMessage = await git(repo, ["show", "-s", "--format=%B", receipt.commitSha]);
    await git(repo, ["commit", "-m", mergeMessage]);
    const laterHead = await git(repo, ["rev-parse", "HEAD"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: receipt.commitSha });

    expect({ status: response.status, body: await response.json() }).toMatchObject({
      status: 200,
      body: {
        sourceSha,
        commitSha: receipt.commitSha,
        cleanup: { status: "skipped" },
        event: { status: "succeeded" },
      },
    });
    const delivery = await deliveries("replayed");
    expect(delivery).toEqual({
      commitSha: receipt.commitSha,
      sourceCommitSha: sourceSha,
      repoPath: normalize(await git(repo, ["rev-parse", "--show-toplevel"])),
      worktreePath: workspace.root_path,
      workspaceId: workspace.id,
      anchors: [],
      mounted: false,
    });
    expect(delivery).toEqual(await deliveries("first"));
    const copiedMarker = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: laterHead });
    expect(copiedMarker.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(laterHead);
  });

  test("replays the recorded source without mounting a workspace that advanced after the merge", async () => {
    const { workspace, projectId } = await newWorkspace("merge-source-advanced");
    const deliveries = await enableMergeObserver(projectId);
    await writeFile(join(workspace.root_path, "file.txt"), "first revision\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "First revision"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const merged = await post(`/workspaces/${workspace.id}/merge`, {});
    expect(merged.status).toBe(200);
    const { commitSha } = await merged.json();
    expect(await deliveries("first")).toMatchObject({
      sourceCommitSha: sourceSha,
      mounted: true,
    });

    await writeFile(join(workspace.root_path, "file.txt"), "second revision\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Second revision"]);

    const replay = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: commitSha });

    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ commitSha, sourceSha, event: { status: "succeeded" } });
    expect(await deliveries("replayed")).toMatchObject({
      sourceCommitSha: sourceSha,
      workspaceId: workspace.id,
      mounted: false,
    });
    expect(await readFile(join(workspace.root_path, "file.txt"), "utf8")).toBe("second revision\n");
  });
};
const registerInterruptedMerge = () => {
  test("keeps both branches unchanged if the root checkout moves while recording intent", async () => {
    const { repo, workspace } = await newWorkspace("checkout-moved");
    await git(repo, ["branch", "release"]);
    const main = await git(repo, ["rev-parse", "main"]);
    const release = await git(repo, ["rev-parse", "release"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const failure = await mergeWorkspaceCommit(repo, workspace.branch, "WS", {
      prepare: async () => {
        await git(repo, ["checkout", "release"]);
      },
      prepareCommit: async () => {},
      discard: async () => {},
    }).catch((error: Error) => error.message);

    expect(failure).toBe("The target checkout changed while preparing the merge. Try again.");
    expect(await git(repo, ["rev-parse", "main"])).toBe(main);
    expect(await git(repo, ["rev-parse", "release"])).toBe(release);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
  });

  test("leaves an existing Git merge in progress alone even when its index is clean", async () => {
    const { repo, workspace } = await newWorkspace("existing-merge");
    await git(repo, ["checkout", "-b", "empty-merge"]);
    await git(repo, ["commit", "--allow-empty", "-m", "Empty change"]);
    await git(repo, ["checkout", "main"]);
    await git(repo, ["merge", "--no-ff", "--no-commit", "empty-merge"]);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
    const mergeHead = await git(repo, ["rev-parse", "MERGE_HEAD"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Finish the Git operation already in progress before merging." });
    expect(await git(repo, ["rev-parse", "MERGE_HEAD"])).toBe(mergeHead);
  });

  test("keeps a draft written while stopping workspace sessions for cleanup", async () => {
    const { repo, workspace } = await newWorkspace("late-draft");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const originalList = handle.deps.workspaceSessionService.listByWorkspace;
    handle.deps.workspaceSessionService.listByWorkspace = async (id) => {
      if (id === workspace.id) await writeFile(join(workspace.root_path, "late.txt"), "Keep this draft");
      return originalList(id);
    };
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        commitSha: await git(repo, ["rev-parse", "HEAD"]),
        sourceSha,
        cleanup: { status: "failed", error: "The workspace has uncommitted changes." },
      });
      expect(await readFile(join(workspace.root_path, "late.txt"), "utf8")).toBe("Keep this draft");
      expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
      expect((await handle.deps.workspaceService.get(workspace.id))?.provider_operation_id).toBeNull();
    } finally {
      handle.deps.workspaceSessionService.listByWorkspace = originalList;
    }
  });

  test("does not commit to another branch when a Git hook switches the checkout", async () => {
    const { repo, workspace } = await newWorkspace("checkout-from-hook");
    await git(repo, ["branch", "release"]);
    const before = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    await writeFile(join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\ngit checkout release\n", { mode: 0o755 });

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await git(repo, ["symbolic-ref", "--short", "HEAD"])).toBe("release");
    expect(await git(repo, ["rev-parse", "main"])).toBe(before);
    expect(await git(repo, ["rev-parse", "release"])).toBe(before);
  });

  test("replays the commit if the process stops after Git updates the ref but before it returns the SHA", async () => {
    const { repo, workspace } = await newWorkspace("interrupted-merge-process");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const marker = join(repo, ".git", "merge-post-commit-entered");
    const release = join(repo, ".git", "merge-post-commit-release");
    await writeFile(
      join(repo, ".git", "hooks", "post-commit"),
      "#!/bin/sh\ngit rev-parse HEAD > .git/merge-post-commit-sha && mv .git/merge-post-commit-sha .git/merge-post-commit-entered\nwhile [ ! -f .git/merge-post-commit-release ]; do sleep 0.05; done\n",
      { mode: 0o755 },
    );
    const stored = await handle.deps.workspaceService.get(workspace.id);
    const input = {
      repo,
      worktreePath: workspace.root_path,
      workspace: workspaceMergeSnapshotSchema.parse({ ...stored, anchors_json: stored?.anchors_json ?? [] }),
    };
    const gitModule = new URL("../workspace-merge-git.ts", import.meta.url).href;
    const receiptModule = new URL("../workspace-merge-receipts.ts", import.meta.url).href;
    const command = `
    import { mergeWorkspaceCommit } from ${JSON.stringify(gitModule)};
    import { createWorkspaceMergeReceipts } from ${JSON.stringify(receiptModule)};
    const input = ${JSON.stringify(input)};
    const receipts = createWorkspaceMergeReceipts(${JSON.stringify(storageRoot)});
    await mergeWorkspaceCommit(input.repo, input.workspace.branch, input.workspace.workspace_shorthand, {
      prepare: (merge) => receipts.prepare({ ...input, ...merge }),
      prepareCommit: (merge) => receipts.prepareCommit({ ...input, ...merge }),
      discard: (operation, sha) => receipts.remove(input.workspace.project_id, operation, sha),
    });
  `;
    const child = Bun.spawn([process.execPath, "-e", command], { stdout: "ignore", stderr: "inherit" });
    try {
      const deadline = Date.now() + 8_000;
      while (!existsSync(marker) && !child.killed && child.exitCode === null && Date.now() < deadline)
        await Bun.sleep(20);
      const commitSha = (await readFile(marker, "utf8")).trim();
      expect(commitSha).toBe(await git(repo, ["rev-parse", "HEAD"]));
      expect(child.exitCode).toBeNull();
      child.kill("SIGKILL");
      expect(await child.exited).not.toBe(0);

      const replay = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: commitSha });

      expect(replay.status).toBe(200);
      expect(await replay.json()).toMatchObject({ commitSha, sourceSha, event: { status: "succeeded" } });
    } finally {
      await writeFile(release, "");
      if (child.exitCode === null) child.kill();
      await child.exited;
    }
  }, 20_000);
};
const registerCommitRecovery = () => {
  test("replays a commit when Git advanced the target before receipt finalization", async () => {
    const { repo, workspace } = await newWorkspace("merge-finalization");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const receipts = handle.deps.workspaceMergeReceipts;
    const finalize = receipts.finalize;
    receipts.finalize = async () => {
      throw new Error("Receipt finalization was interrupted");
    };
    try {
      const merged = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });
      const commitSha = await git(repo, ["rev-parse", "HEAD"]);
      expect(merged.status).toBe(200);
      expect(await merged.json()).toMatchObject({
        commitSha,
        cleanup: { status: "failed" },
        event: { status: "failed" },
      });
      const replay = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: commitSha });
      expect(replay.status).toBe(200);
      expect(await replay.json()).toMatchObject({ commitSha, event: { status: "succeeded" } });
      expect(await git(repo, ["rev-parse", "HEAD"])).toBe(commitSha);
    } finally {
      receipts.finalize = finalize;
    }
  });

  test.each([
    ["plain-rejection", "exit 1"],
    ["formatting-rejection", "printf 'formatted\\n' > file.txt\ngit add file.txt\nexit 1"],
  ])("rolls back its staged squash when a Git hook refuses the commit (%s)", async (name, commands) => {
    const { repo, workspace } = await newWorkspace(name);
    const before = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await writeFile(join(workspace.root_path, "added.txt"), "new file\n");
    await git(workspace.root_path, ["add", "file.txt", "added.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const hook = join(repo, ".git", "hooks", "pre-commit");
    await writeFile(hook, `#!/bin/sh\n${commands}\n`, { mode: 0o755 });

    const rejected = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(rejected.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(before);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");

    await rm(hook);
    const retry = await post(`/workspaces/${workspace.id}/merge`, {});
    expect(retry.status).toBe(200);
    expect(await readFile(join(repo, "added.txt"), "utf8")).toBe("new file\n");
  });

  test("honors required source signatures and verifies them against the repository configuration", async () => {
    const { repo, workspace } = await newWorkspace("signed-merge");
    const before = await git(repo, ["rev-parse", "HEAD"]);
    await git(repo, ["config", "merge.verifySignatures", "true"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Unsigned workspace change"]);

    const rejected = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(rejected.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(before);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");

    const key = join(root, "merge-identity");
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    const signers = join(repo, ".git", "merge-signers");
    await writeFile(signers, `merge-test@example.test ${await readFile(`${key}.pub`, "utf8")}`);
    await git(repo, ["config", "gpg.format", "ssh"]);
    await git(repo, ["config", "gpg.ssh.allowedSignersFile", ".git/merge-signers"]);
    await git(workspace.root_path, ["-c", `user.signingKey=${key}`, "commit", "--amend", "--no-edit", "-S"]);

    const signed = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(signed.status).toBe(200);
    expect(await readFile(join(repo, "file.txt"), "utf8")).toBe("merge this\n");
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
  });

  test("includes the files staged by a post-merge hook in the squash commit", async () => {
    const { repo, workspace } = await newWorkspace("post-merge-generated");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const hooks = ".git/merge-hooks";
    await mkdir(join(repo, hooks));
    await git(repo, ["config", "core.hooksPath", hooks]);
    await writeFile(join(repo, hooks, "pre-commit"), '#!/bin/sh\ntest "$GIT_EDITOR" = :\n', { mode: 0o755 });
    await writeFile(
      join(repo, hooks, "post-merge"),
      "#!/bin/sh\n[ \"$1\" = 1 ] || exit 1\nprintf 'generated\\n' > generated.txt\ngit add generated.txt\n",
      { mode: 0o755 },
    );

    await writeFile(
      join(repo, hooks, "prepare-commit-msg"),
      "#!/bin/sh\nprintf 'custom squash subject\\n' > \"$1\"\n",
      {
        mode: 0o755,
      },
    );
    await writeFile(
      join(repo, hooks, "post-commit"),
      '#!/bin/sh\ntest "$GIT_EDITOR" = : && printf "done" > .git/post-commit-ran\n',
      { mode: 0o755 },
    );

    await writeFile(
      join(repo, hooks, "reference-transaction"),
      '#!/bin/sh\nif [ "$1" = committed ]; then : > .git/index.lock; fi\n',
      { mode: 0o755 },
    );

    const response = await post(`/workspaces/${workspace.id}/merge`, {});
    const lock = join(repo, ".git", "index.lock");
    expect(existsSync(lock)).toBe(true);
    await rm(lock);

    expect(response.status).toBe(200);
    expect(await git(repo, ["show", "HEAD:generated.txt"])).toBe("generated");
    expect(await git(repo, ["show", "-s", "--format=%s", "HEAD"])).toBe("custom squash subject");
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
    expect(await readFile(join(repo, ".git", "post-commit-ran"), "utf8")).toBe("done");
  });
};
const registerCheckoutProtection = () => {
  test("keeps unrelated changes staged independently during a successful Git hook", async () => {
    const { repo, workspace } = await newWorkspace("failed-hook");
    await writeFile(join(repo, "unrelated.txt"), "original\n");
    await git(repo, ["add", "unrelated.txt"]);
    await git(repo, ["commit", "-m", "Unrelated tracked file"]);
    const before = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    await writeFile(
      join(repo, ".git", "hooks", "pre-commit"),
      "#!/bin/sh\nprintf 'keep me\\n' > unrelated.txt\nunset GIT_INDEX_FILE\ngit add unrelated.txt\n",
      { mode: 0o755 },
    );

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(before);
    expect(await git(repo, ["show", ":unrelated.txt"])).toBe("keep me");
    expect(await readFile(join(repo, "unrelated.txt"), "utf8")).toBe("keep me\n");
  });

  test("preserves ignored files written while validating the generated workspace config", async () => {
    const { repo, workspace, projectId } = await newWorkspace("late-ignored");
    await writeFile(join(workspace.root_path, ".gitignore"), ".pstdio/config.json\n*.private\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Ignore a local file"]);
    expect(await git(workspace.root_path, ["ls-files", "--others", "--ignored", "--exclude-standard"])).toBe(
      ".pstdio/config.json",
    );
    expect(await git(workspace.root_path, ["status", "--porcelain"])).toBe("");
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const originalGetDefault = handle.deps.workspaceService.getDefault;
    const draft = join(workspace.root_path, "late.private");
    let configReads = 0;
    handle.deps.workspaceService.getDefault = async (id) => {
      if (id === projectId && ++configReads === 2) await writeFile(draft, "Keep this draft");
      return originalGetDefault(id);
    };
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        commitSha: await git(repo, ["rev-parse", "HEAD"]),
        sourceSha,
        cleanup: { status: "failed", error: "The workspace has ignored files." },
      });
      expect(await readFile(draft, "utf8")).toBe("Keep this draft");
      expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
    } finally {
      handle.deps.workspaceService.getDefault = originalGetDefault;
    }
  });

  test.each([
    "--assume-unchanged",
    "--skip-worktree",
  ])("preserves tracked drafts that Git hides from status (%s)", async (flag) => {
    const { repo, workspace } = await newWorkspace(`hidden-draft-${flag}`);
    await writeFile(join(workspace.root_path, "merge.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    await git(workspace.root_path, ["update-index", flag, "file.txt"]);
    const draft = join(workspace.root_path, "file.txt");
    await writeFile(draft, "Keep this draft\n");
    expect(await git(workspace.root_path, ["status", "--porcelain"])).toBe("");

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
      sourceSha,
      cleanup: { status: "failed", error: "Git hides tracked workspace files from change detection." },
    });
    expect(await readFile(draft, "utf8")).toBe("Keep this draft\n");
    expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
  });

  test("keeps ignored files during guarded cleanup", async () => {
    const { repo, workspace } = await newWorkspace("ignored-draft");
    await writeFile(join(workspace.root_path, ".gitignore"), "private.txt\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Ignore a local file"]);
    await writeFile(join(workspace.root_path, "private.txt"), "Keep this draft");
    expect(await git(workspace.root_path, ["status", "--porcelain"])).toBe("");

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
      cleanup: { status: "failed", error: "The workspace has ignored files." },
    });
    expect(await readFile(join(workspace.root_path, "private.txt"), "utf8")).toBe("Keep this draft");
  });

  test("keeps the source and suppresses delivery if a post-commit hook removes the squash from the target", async () => {
    const { repo, workspace } = await newWorkspace("rewound-target");
    const originalTarget = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "file.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    await writeFile(join(repo, ".git", "hooks", "post-commit"), "#!/bin/sh\ngit reset --hard HEAD~1\n", {
      mode: 0o755,
    });

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      sourceSha,
      cleanup: { status: "failed" },
      event: { status: "failed", replayable: false },
    });
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(originalTarget);
    expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
  });

  test("uses the current target branch's Git merge options", async () => {
    const { repo, workspace } = await newWorkspace("merge-options");
    await git(repo, ["config", "extensions.worktreeConfig", "true"]);
    await git(repo, ["config", "--worktree", "branch.main.mergeOptions", "-Xours"]);
    await writeFile(join(repo, "file.txt"), "target\n");
    await git(repo, ["add", "file.txt"]);
    await git(repo, ["commit", "-m", "Target change"]);
    await writeFile(join(workspace.root_path, "file.txt"), "workspace\n");
    await writeFile(join(workspace.root_path, "other.txt"), "workspace contribution\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(200);
    expect(await readFile(join(repo, "file.txt"), "utf8")).toBe("target\n");
    expect(await readFile(join(repo, "other.txt"), "utf8")).toBe("workspace contribution\n");
  });
};
const registerIgnoredFiles = () => {
  test.each([
    ["Private.txt", "private.txt"],
    ["ς.local", "σ.local"],
    [" note.local", " note.local"],
  ])("refuses to overwrite ignored target content at %s", async (localPath, alternateSpelling) => {
    const { repo, workspace } = await newWorkspace(`target-ignored-${localPath}`);
    await writeFile(join(repo, ".gitignore"), `${localPath}\n`);
    await git(repo, ["add", ".gitignore"]);
    await git(repo, ["commit", "-m", "Ignore a local file"]);
    const before = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(repo, localPath), "Keep this local file");
    const sourcePath = existsSync(join(repo, alternateSpelling)) ? alternateSpelling : localPath;
    await writeFile(join(workspace.root_path, sourcePath), "Workspace candidate");
    await git(workspace.root_path, ["add", "-f", sourcePath]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(before);
    expect(await readFile(join(repo, localPath), "utf8")).toBe("Keep this local file");
  });

  test.each([false, true])("protects only edited ignored metadata (edited=%s)", async (edited) => {
    const { repo, workspace } = await newWorkspace(`ignored-metadata-${edited}`);
    await writeFile(join(workspace.root_path, ".gitignore"), ".pstdio/\n");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Ignore workspace metadata"]);
    const configIgnore = join(workspace.root_path, ".pstdio", ".gitignore");
    if (edited) await writeFile(configIgnore, "config.json\ncustom-local-drafts/\n");
    expect(await git(workspace.root_path, ["status", "--porcelain"])).toBe("");

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cleanup: edited ? { status: "failed", error: "The workspace has ignored files." } : { status: "succeeded" },
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
    });
    expect(existsSync(workspace.root_path)).toBe(edited);
    if (edited) expect(await readFile(configIgnore, "utf8")).toContain("custom-local-drafts/");
  });

  test("preserves ordinary untracked drafts when repository status hides them", async () => {
    const { repo, workspace } = await newWorkspace("hidden-untracked-draft");
    await git(repo, ["config", "status.showUntrackedFiles", "no"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const draft = join(workspace.root_path, "draft.txt");
    await writeFile(draft, "Keep this draft\n");
    expect(await git(workspace.root_path, ["status", "--porcelain"])).toBe("");

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cleanup: { status: "failed", error: "The workspace has uncommitted changes." },
      event: { status: "succeeded" },
    });
    expect(await readFile(draft, "utf8")).toBe("Keep this draft\n");
  });

  test("keeps a checkout usable if a tracked file is removed during cleanup preparation", async () => {
    const { workspace } = await newWorkspace("tracked-draft-during-cleanup");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const update = handle.deps.workspaceService.updateProviderProjection;
    const file = join(workspace.root_path, "file.txt");
    handle.deps.workspaceService.updateProviderProjection = async (id, patch) => {
      const result = await update(id, patch);
      if (id === workspace.id && patch.provider_error_json?.code.startsWith("merge_cleanup_pending.")) await rm(file);
      return result;
    };
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        cleanup: { status: "failed", error: "The workspace has uncommitted changes." },
        event: { status: "succeeded" },
      });
      expect((await handle.deps.workspaceService.get(workspace.id))?.provider_state).toBe("ready");
      expect(existsSync(workspace.root_path)).toBe(true);
      expect(existsSync(file)).toBe(false);
    } finally {
      handle.deps.workspaceService.updateProviderProjection = update;
    }
  });

  test("keeps a locked checkout usable when Git refuses removal and allows cleanup retry", async () => {
    const { repo, workspace } = await newWorkspace("locked-cleanup");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    await git(repo, ["worktree", "lock", workspace.root_path]);

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    const commitSha = await git(repo, ["rev-parse", "HEAD"]);
    expect(await response.json()).toMatchObject({ commitSha, cleanup: { status: "failed" } });
    expect((await handle.deps.workspaceService.get(workspace.id))?.provider_state).toBe("ready");
    expect(await readFile(join(workspace.root_path, "file.txt"), "utf8")).toBe("merge this\n");

    await git(repo, ["worktree", "unlock", workspace.root_path]);
    const retry = await post(`/workspaces/${workspace.id}/merge`, { cleanupCommit: commitSha });

    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ commitSha, cleanup: { status: "succeeded" } });
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(commitSha);
  });
};
const registerCleanupRecovery = () => {
  test("retries finalization from a verified receipt after checkout removal interrupts cleanup", async () => {
    const { repo, workspace } = await newWorkspace("interrupted-cleanup");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    const softDelete = handle.deps.workspaceService.softDelete;
    handle.deps.workspaceService.softDelete = async (id, options) => {
      if (id === workspace.id) throw new Error("Workspace finalization interrupted");
      return softDelete(id, options);
    };
    let commitSha: string;
    try {
      const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });
      expect(response.status).toBe(200);
      commitSha = await git(repo, ["rev-parse", "HEAD"]);
      expect(await response.json()).toMatchObject({ commitSha, cleanup: { status: "failed" } });
      expect(existsSync(workspace.root_path)).toBe(false);
      expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
      const retained = await handle.deps.workspaceService.get(workspace.id);
      expect(retained).toMatchObject({
        deleted_at: null,
        provider_state: "failed",
        provider_error_json: { code: `merge_cleanup_pending.${commitSha}`, retryable: false },
      });
    } finally {
      handle.deps.workspaceService.softDelete = softDelete;
    }

    const ordinaryDelete = await handle.app.request(`/v1/workspaces/${workspace.id}`, { method: "DELETE" });
    expect(ordinaryDelete.ok).toBe(false);
    expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);

    const replay = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: commitSha });
    expect(await replay.json()).toMatchObject({ cleanup: { status: "skipped" } });
    expect((await handle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeNull();

    for (let attempt = 0; attempt < 2; attempt++) {
      const retry = await post(`/workspaces/${workspace.id}/merge`, { cleanupCommit: commitSha });
      expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({
        commitSha,
        sourceSha,
        cleanup: { status: "succeeded" },
        event: { status: "skipped" },
      });
    }
    expect((await handle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeTruthy();
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(commitSha);
    expect(await git(repo, ["branch", "--list", workspace.branch])).toBe("");
  });

  test("reports a retained branch without leaving a ready workspace after checkout removal", async () => {
    const { repo, workspace } = await newWorkspace("blocked-branch-cleanup");
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    await writeFile(
      join(repo, ".git", "hooks", "reference-transaction"),
      `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  [ "$ref" != "refs/heads/${workspace.branch}" ] || exit 1
done
`,
      { mode: 0o755 },
    );

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cleanup: { status: "failed", error: expect.stringContaining("branch cleanup did not complete") },
      event: { status: "succeeded" },
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
    });
    expect(existsSync(workspace.root_path)).toBe(false);
    expect((await handle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeTruthy();
    expect(await git(repo, ["rev-parse", workspace.branch])).toBe(sourceSha);
  });

  test("restores the source ref if another checkout adopts it during branch deletion", async () => {
    const { repo, workspace } = await newWorkspace("branch-adoption");
    const other = join(root, "other-branch-adoption");
    await git(repo, ["worktree", "add", "-b", "other-checkout", other]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
    await writeFile(
      join(repo, ".git", "hooks", "reference-transaction"),
      `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  [ "$old" = "${sourceSha}" ] && [ "$ref" = "refs/heads/${workspace.branch}" ] || continue
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
  git -C ${JSON.stringify(other)} switch ${workspace.branch}
done
`,
      { mode: 0o755 },
    );

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cleanup: { status: "failed", error: expect.stringContaining("checked out") },
      event: { status: "succeeded" },
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
    });
    expect(await git(other, ["symbolic-ref", "--short", "HEAD"])).toBe(workspace.branch);
    expect(await git(other, ["rev-parse", "HEAD"])).toBe(sourceSha);
  }, 12_000);
};
const registerBranchDeletion = () => {
  test("fences source deletion against a concurrent target ref update", async () => {
    const { repo, workspace } = await newWorkspace("guarded-source-delete");
    const originalTarget = await git(repo, ["rev-parse", "HEAD"]);
    await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
    await writeFile(
      join(repo, ".git", "hooks", "reference-transaction"),
      `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  [ "$ref" = "refs/heads/${workspace.branch}" ] || continue
  git update-ref --no-deref refs/heads/main ${originalTarget} 2>/dev/null
  printf '%s' "$?" > .git/rewind-result
done
`,
      { mode: 0o755 },
    );

    const response = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      cleanup: { status: "succeeded" },
      event: { status: "succeeded" },
      commitSha: await git(repo, ["rev-parse", "HEAD"]),
    });
    expect(await git(repo, ["rev-parse", "HEAD"])).not.toBe(originalTarget);
    expect(await readFile(join(repo, ".git", "rewind-result"), "utf8")).not.toBe("0");
  });

  test.each([
    ".git/info/attributes",
    ".git/repo-attributes",
  ])("uses the repository's local attributes from %s with a custom merge driver", async (attributes) => {
    const { repo, workspace } = await newWorkspace(
      attributes.endsWith("repo-attributes") ? "config-attrs" : "info-attrs",
    );
    await git(repo, ["config", "branch.main.mergeOptions", "--no-edit"]);
    await git(repo, ["config", "merge.keep-local.driver", "true"]);
    if (attributes.endsWith("repo-attributes")) await git(repo, ["config", "core.attributesFile", attributes]);
    await writeFile(join(repo, attributes), "file.txt merge=keep-local\n");
    await writeFile(join(repo, "file.txt"), "target\n");
    await git(repo, ["add", "file.txt"]);
    await git(repo, ["commit", "-m", "Target change"]);
    await writeFile(join(workspace.root_path, "file.txt"), "workspace\n");
    await writeFile(join(workspace.root_path, "other.txt"), "workspace contribution\n");
    await git(workspace.root_path, ["add", "-A"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(200);
    expect(await readFile(join(repo, "file.txt"), "utf8")).toBe("target\n");
    expect(await readFile(join(repo, "other.txt"), "utf8")).toBe("workspace contribution\n");
  });

  test("allows additions alongside ignored files without replacing them", async () => {
    const { repo, workspace } = await newWorkspace("ignored-sibling");
    await writeFile(join(repo, ".gitignore"), "assets/\n");
    await git(repo, ["add", ".gitignore"]);
    await git(repo, ["commit", "-m", "Ignore local assets"]);
    await mkdir(join(repo, "assets"));
    await writeFile(join(repo, "assets", "private.txt"), "Keep this local file");
    await mkdir(join(workspace.root_path, "assets"));
    await writeFile(join(workspace.root_path, "assets", "new.txt"), "Workspace candidate");
    await git(workspace.root_path, ["add", "-f", "assets/new.txt"]);
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(200);
    expect(await readFile(join(repo, "assets", "private.txt"), "utf8")).toBe("Keep this local file");
    expect(await readFile(join(repo, "assets", "new.txt"), "utf8")).toBe("Workspace candidate");
  });

  test.skipIf(process.platform !== "linux")("protects ignored names that contain non-UTF-8 bytes", async () => {
    const { repo, workspace } = await newWorkspace("ignored-binary-name");
    await writeFile(join(repo, ".gitignore"), "*.local\n");
    await git(repo, ["add", ".gitignore"]);
    await git(repo, ["commit", "-m", "Ignore a local file"]);
    const before = await git(repo, ["rev-parse", "HEAD"]);
    const name = Buffer.concat([Buffer.from([0xff]), Buffer.from(".local")]);
    const path = (root: string) => Buffer.concat([Buffer.from(`${root}/`), name]);
    await writeFile(path(repo), "Keep this local file");
    await writeFile(path(workspace.root_path), "Workspace candidate");
    await git(workspace.root_path, ["add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], {
      stdin: Buffer.concat([name, Buffer.from([0])]),
    });
    await git(workspace.root_path, ["commit", "-m", "Workspace change"]);

    const response = await post(`/workspaces/${workspace.id}/merge`, {});

    expect(response.status).toBe(409);
    expect(await git(repo, ["rev-parse", "HEAD"])).toBe(before);
    expect(await readFile(path(repo), "utf8")).toBe("Keep this local file");
  });
};

describeProjectApp("workspace merge", (setup) => {
  setup((app, base, storage) => {
    handle = app;
    root = base;
    storageRoot = storage;
  });
  registerProviderCleanup();
  registerMergeReplay();
  registerInterruptedMerge();
  registerCommitRecovery();
  registerCheckoutProtection();
  registerIgnoredFiles();
  registerCleanupRecovery();
  registerBranchDeletion();
});
