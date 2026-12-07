import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "pstdio-wt";
import { createTestApp } from "../../../test-utils/create-test-app";
import { enableGitWorkspaceProvider } from "../../../test-utils/git-workspace-provider.fixture";

let root: string;
let handle: Awaited<ReturnType<typeof createTestApp>>;
const originalHome = process.env.PSTDIO_HOME;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "pstdio-merge-workspace-"));
  process.env.PSTDIO_HOME = join(root, "home");
  handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
});

afterAll(async () => {
  await handle?.close();
  if (originalHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = originalHome;
  await rm(root, { recursive: true, force: true });
});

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
  return { repo, workspace };
};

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

test("clears a failed squash without changing the existing target commit", async () => {
  const { repo, workspace } = await newWorkspace("conflicting-merge");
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
  const { repo, workspace } = await newWorkspace("merge-replay");
  await writeFile(join(workspace.root_path, "file.txt"), "merge this\n");
  await git(workspace.root_path, ["add", "-A"]);
  await git(workspace.root_path, ["commit", "-m", "Workspace change"]);
  const sourceSha = await git(workspace.root_path, ["rev-parse", "HEAD"]);
  const merged = await post(`/workspaces/${workspace.id}/merge`, { deleteAfter: true });
  const receipt = await merged.json();
  expect(receipt).toMatchObject({ sourceSha, cleanup: { status: "succeeded" } });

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
  const copiedMarker = await post(`/workspaces/${workspace.id}/merge`, { replayCommit: laterHead });
  expect(copiedMarker.status).toBe(409);
  expect(await git(repo, ["rev-parse", "HEAD"])).toBe(laterHead);
});
