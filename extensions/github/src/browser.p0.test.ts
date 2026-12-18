import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { findMergedPrs, readCi, readPrs, resolvePrs, resolveRuns } from "./commands";
import { parsePullRequest, parseRun, pullRequestResource, runResource } from "./identity";
import { list } from "./list";

test("a browser grant reads PR checks and jobs and keeps status icons scoped to the current grant", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: { extensionId: "pstdio.github" },
  });
  const pr = "https://github.com/acme/items/pull/42",
    run = "https://github.com/acme/items/actions/runs/50";
  let grantId = "first",
    processes = 0;
  ctx.process.run = async () => {
    processes++;
    throw Error("no CLI");
  };
  ctx.connections.oauthStatus = async () => ({ status: "connected", grantId, scopes: [], expiresAt: null });
  ctx.connections.request = async <T>(id: string, input: { path: string }) => {
    expect(id).toBe("github");
    const node = {
      url: pr,
      state: "OPEN",
      headRefOid: "head",
      baseRefName: "main",
      isInMergeQueue: grantId === "first",
      reviewDecision: "APPROVED",
      commits: {
        nodes: [
          { commit: { statusCheckRollup: { contexts: { nodes: [{ name: "build", detailsUrl: `${run}/job/1` }] } } } },
        ],
      },
    };
    let body: unknown = {
      html_url: run,
      id: 50,
      head_sha: "head",
      status: "completed",
      conclusion: "failure",
      run_attempt: 1,
    };
    if (input.path === "/graphql") body = { data: { repository: { pr42: node, pullRequest: node } } };
    if (input.path.includes("/jobs")) body = { jobs: [{ name: "build", steps: [] }] };
    return { status: 200, body: body as T, headers: {} };
  };
  const refs = { resources: [pullRequestResource(parsePullRequest(pr)!, ctx.projectId)] };
  expect((await resolvePrs.run(ctx, refs))[0]?.resource.iconLabel).toBe("Queued");
  expect(
    (await resolveRuns.run(ctx, { resources: [runResource(parseRun(run)!, ctx.projectId)] }))[0]?.resource.iconLabel,
  ).toBe("Failed");
  expect(await readPrs.run(ctx, { ids: [pr] })).toMatchObject([
    { headRefOid: "head", statusCheckRollup: [{ name: "build" }] },
  ]);
  expect(await readCi.run(ctx, { ids: [run] })).toMatchObject([{ databaseId: 50, jobs: [{ name: "build" }] }]);
  grantId = "second";
  expect((await resolvePrs.run(ctx, refs))[0]?.resource.iconLabel).toBe("Approved");
  expect(processes).toBe(0);
});

test("repository discovery uses the connected account and cannot mix grants", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: { extensionId: "pstdio.github" },
  });
  ctx.workspaces.getDefault = async () => ({ id: "home", rootPath: "/example", executionKind: "local" });
  let grantId = "first";
  ctx.connections.oauthStatus = async () => ({ status: "connected", grantId, scopes: [], expiresAt: null });
  ctx.process.run = async () => ({ exitCode: 1, stdout: "", stderr: "missing" });
  expect(await findMergedPrs.run(ctx, { branches: ["feat"] })).toEqual([]);
  ctx.process.run = async ({ command }) => {
    expect(command[0]).toBe("git");
    return { exitCode: 0, stdout: "git@github.com:acme/tools.git", stderr: "" };
  };
  const pr = "https://github.com/acme/tools/pull/42";
  let change = false;
  ctx.connections.request = async <T>(_id: string, input: { path: string }) => {
    if (change && input.path.includes("actions")) grantId = "new";
    const body =
      input.path === "/graphql"
        ? { data: { repository: { pullRequests: { nodes: [{ url: pr, title: "Open", isInMergeQueue: true }] } } } }
        : { workflow_runs: [] };
    return { status: 200, body: body as T, headers: {} };
  };
  expect(await findMergedPrs.run(ctx, { branches: ["feat"] })).toEqual([{ branch: "feat", id: pr }]);
  expect((await list.run(ctx, {})).rows[0]?.values.status).toBe("Queued");
  change = true;
  expect((await list.run(ctx, {})).rows.some((row) => row.id === pr)).toBe(false);
});

test("Enterprise CLI reads stay independent of GitHub.com device authorization", async () => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    overrides: { extensionId: "pstdio.github" },
  });
  ctx.workspaces.getDefault = async () => ({ id: "home", rootPath: "/example", executionKind: "local" });
  const url = "https://enterprise.example/org/project/pull/42";
  const seen: string[][] = [];
  ctx.process.run = async ({ command }) => {
    seen.push([...command]);
    let stdout = JSON.stringify([{ url, title: "Enterprise" }]);
    if (command[0] === "git") stdout = "git@enterprise.example:org/project.git";
    if (command[1] === "config") stdout = "tester";
    if (command[1] === "api") stdout = JSON.stringify({ data: { repository: { pr42: { url, state: "MERGED" } } } });
    if (command[2] === "view") stdout = JSON.stringify({ state: "MERGED", headRefOid: "abc", baseRefName: "main" });
    return { exitCode: 0, stdout, stderr: "" };
  };
  ctx.connections.oauthStatus = async () => ({ status: "connected", grantId: "current", scopes: [], expiresAt: null });
  expect(await findMergedPrs.run(ctx, { branches: ["feat"] })).toEqual([{ branch: "feat", id: url }]);
  expect((await list.run(ctx, {})).rows[0]?.id).toBe(url);
  ctx.connections.oauthStatus = async () => ({ status: "reconnect_required" });
  const publicUrl = url.replace("enterprise.example", "github.com");
  const result = await readPrs.run(ctx, { ids: [url, publicUrl] });
  expect(result).toMatchObject([{ state: "MERGED" }, { error: expect.any(String) }]);
  const resources = [url, publicUrl].map((id) => pullRequestResource(parsePullRequest(id)!, ctx.projectId));
  const resolved = await resolvePrs.run(ctx, { resources });
  expect(resolved.map((x) => x.resource.icon)).toEqual(["git-merge", "git-pull-request"]);
  expect(seen.flat()).not.toContain(publicUrl);
});

test.each([
  "status",
  "evidence",
])("a slower Enterprise %s read cannot return GitHub.com data after an account switch", async (kind) => {
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    projectId: `mixed-${kind}`,
    overrides: { extensionId: "pstdio.github" },
  });
  const pr = "https://github.com/acme/items/pull/90",
    enterprise = pr.replace("github.com", "enterprise.example");
  let grantId = "original";
  const githubRead = Promise.withResolvers<void>();
  ctx.connections.oauthStatus = async () => ({ status: "connected", grantId, scopes: [], expiresAt: null });
  const node = { url: pr, state: "MERGED", headRefOid: "abc", baseRefName: "main", commits: { nodes: [] } };
  ctx.connections.request = async <T>() => {
    githubRead.resolve();
    return { status: 200, body: { data: { repository: { pr90: node, pullRequest: node } } } as T, headers: {} };
  };
  ctx.process.run = async ({ command }) => {
    if (command[1] === "config") return { exitCode: 0, stdout: "tester", stderr: "" };
    await githubRead.promise;
    await Bun.sleep(0);
    grantId = "replacement";
    const remote = { ...node, url: enterprise };
    return {
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify(command[1] === "api" ? { data: { repository: { pr90: remote } } } : remote),
    };
  };
  const ids = [pr, enterprise];
  if (kind === "status") {
    const resources = ids.map((id) => pullRequestResource(parsePullRequest(id)!, ctx.projectId));
    const resolved = await resolvePrs.run(ctx, { resources });
    expect(resolved.map((x) => x.resource.icon)).toEqual(["git-pull-request", "git-merge"]);
  } else {
    expect(await readPrs.run(ctx, { ids })).toMatchObject([{ error: expect.any(String) }, { state: "MERGED" }]);
    expect(await readPrs.run(ctx, { ids: [null as unknown as string, enterprise] })).toMatchObject([
      { error: expect.any(String) },
      { state: "MERGED" },
    ]);
  }
});
