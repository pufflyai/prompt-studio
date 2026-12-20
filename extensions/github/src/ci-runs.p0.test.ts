import { expect, test } from "bun:test";
import type { ResourceAnchor, ResourceRef } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import extension from "../extension";
import { importCi, importPr, readCi, resolvePrs, resolveRuns } from "./commands";
import { githubStorage } from "./github-storage.fixture";
import { link } from "./link";
import { list } from "./list";

const runId = "https://github.com/acme/tools/actions/runs/123";
const jobUrl = "https://github.com/Acme/Tools/actions/runs/00123/job/45#step:1:2";
const context = () =>
  makeCommandContext({ storage: githubStorage(), params: {}, overrides: { extensionId: "pstdio.github" } });

test("a job URL discovers, imports and resolves one project-scoped workflow run offline", async () => {
  const ctx = context();
  const provider = extension.commandPaletteResources.find((item) => item.id === "ci-runs");
  expect(provider).toBeDefined();
  const found = await provider!.query(ctx, {
    renderer: { rendererId: "search" },
    providerId: "ci-runs",
    limit: 10,
    query: jobUrl,
  });
  const resource = { id: runId, type: "ci-run", projectId: ctx.projectId, extensionId: "pstdio.github" };
  expect(found.items[0]?.target).toMatchObject({ kind: "href", href: runId });
  expect(await importCi.run(ctx, { url: jobUrl })).toMatchObject(resource);
  await importCi.run(ctx, { url: runId });
  expect(
    (
      await provider!.query(ctx, {
        renderer: { rendererId: "search" },
        providerId: "ci-runs",
        limit: 10,
        query: "tools",
      })
    ).items,
  ).toHaveLength(1);
  expect(
    await resolveRuns.run(ctx, {
      resources: [resource, { ...resource, projectId: "another" }, { ...resource, extensionId: "other" }],
    }),
  ).toMatchObject([{ resource, target: { kind: "href", href: runId } }]);
});

test("run evidence is fresh, scoped to the requested repository, and includes failed steps", async () => {
  const ctx = context();
  const run = {
    url: runId,
    databaseId: 123,
    attempt: 2,
    headSha: "abc123",
    workflowName: "Build",
    headBranch: "main",
    status: "completed",
    conclusion: "failure",
    jobs: [
      {
        name: "Linux",
        status: "completed",
        conclusion: "failure",
        steps: [{ name: "Compile", conclusion: "failure" }],
      },
    ],
  };
  let calls = 0;
  ctx.process.run = async ({ command }) => {
    calls++;
    expect(command).toContain("github.com/acme/tools");
    return { exitCode: 0, stdout: JSON.stringify(run), stderr: "" };
  };
  expect(await readCi.run(ctx, { ids: [runId, runId] })).toMatchObject([{ id: runId, ...run }]);
  expect(calls).toBe(1);
  ctx.process.run = async () => ({ exitCode: 1, stdout: "", stderr: "offline" });
  expect(await readCi.run(ctx, { ids: [runId] })).toEqual([{ id: runId, error: expect.any(String) }]);
  await expect(readCi.run(ctx, { ids: Array(101).fill(runId) })).rejects.toThrow();
});

test("unknown hosts and mismatched runs cannot provide run evidence", async () => {
  const ctx = context();
  const other = runId.replace("github.com", "other.example");
  const calls: string[][] = [];
  ctx.process.run = async ({ command }) => {
    calls.push(command);
    if (command[1] === "config") return { exitCode: 1, stdout: "", stderr: "" };
    return {
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify({ url: other, databaseId: 123, headSha: "abc", status: "completed", jobs: [] }),
    };
  };
  expect(await readCi.run(ctx, { ids: [other, runId] })).toEqual([
    { id: other, error: expect.any(String) },
    { id: runId, error: expect.any(String) },
  ]);
  expect(calls.filter((args) => args[1] === "run")).toHaveLength(1);
});

test("pull requests open on GitHub with canonical metadata when status is unavailable", async () => {
  const ctx = context();
  const id = "https://github.com/acme/tools/pull/42";
  const [pr] = await resolvePrs.run(ctx, { resources: [{ id, type: "pull-request", extensionId: ctx.extensionId }] });
  expect(pr).toMatchObject({
    resource: { id, metadata: { repository: "acme/tools", number: 42, host: "github.com" } },
    target: { kind: "href", href: id },
  });
});

test("linking a PR with checks connects tickets and sessions to each distinct same-repository run", async () => {
  const ctx = context();
  const url = "https://github.com/acme/tools/pull/42";
  const edges = new Map<string, { source: ResourceRef; target: ResourceAnchor }>();
  const key = (ref: ResourceRef) => JSON.stringify([ref.extensionId, ref.type, ref.id]);
  ctx.resources.addAnchors = async (source, targets) => {
    for (const target of targets) edges.set(JSON.stringify([key(source), key(target)]), { source, target });
  };
  ctx.resources.queryAnchors = async ({ resource }) => ({
    items: [...edges.values()].filter((edge) => key(edge.source) === key(resource)),
    nextCursor: null,
  });
  const sources = [
    { type: "session", extensionId: "pstdio", id: "s" },
    { type: "ticket", extensionId: "pstdio.planner", id: "t" },
  ];
  ctx.process.run = async () => ({
    exitCode: 0,
    stderr: "",
    stdout: JSON.stringify({
      headRefOid: "abc",
      baseRefName: "main",
      state: "OPEN",
      statusCheckRollup: [
        { detailsUrl: jobUrl },
        { detailsUrl: runId },
        { detailsUrl: runId.replace("acme", "other") },
        { state: "PENDING" },
      ],
    }),
  });

  for (const resource of sources) {
    for (let i = 0; i < 2; i++) await link.run(ctx, { from: resource, url, includeRuns: true, role: "result" });
    const rows = await ctx.storage.records.getMany([url, runId]);
    expect(rows.map((row) => row?.kind)).toEqual(["reference", "reference"]);
    const links = await ctx.resources.queryAnchors({ resource });
    expect(links.items.map((edge) => edge.target.id).sort()).toEqual([runId, url]);
    expect(links.items.find((edge) => edge.target.id === url)?.target.role).toBe("result");
  }
  const from = sources[0]!;
  const metadata = { plannerLinkedAt: "2026-01-01", plannerLinkId: "original", reviewTitle: "Reviewed" };
  const existing = (await ctx.resources.queryAnchors({ resource: from })).items;
  await ctx.resources.addAnchors(
    from,
    existing.map(({ target }) => ({ ...target, metadata, role: "result" })),
  );
  await link.run(ctx, { from, url, includeRuns: true });
  for (const { target } of (await ctx.resources.queryAnchors({ resource: from })).items)
    expect(target).toMatchObject({ metadata, role: "result" });
  await link.run(ctx, { from, url, includeRuns: true, role: "context" });
  for (const { target } of (await ctx.resources.queryAnchors({ resource: from })).items)
    expect(target).toMatchObject({ metadata, role: target.id === url ? "context" : "result" });
  const fresh = { ...from, id: "new-session" };
  const writes: unknown[] = [];
  ctx.resources.addAnchors = async (source, targets) => {
    writes.push({ source, targets: targets.map((item) => item.id) });
    throw new Error("Rejected by owner");
  };
  await expect(link.run(ctx, { from: fresh, url, includeRuns: true })).rejects.toThrow("Rejected by owner");
  expect(writes).toEqual([{ source: fresh, targets: [url, runId] }]);
  await expect(link.run(ctx, { from: { ...sources[0]!, projectId: "another" }, url })).rejects.toThrow();
  expect(writes).toHaveLength(1);
});

test("list keeps saved runs available when only the live PR query succeeds", async () => {
  const ctx = context();
  ctx.workspaces.getDefault = async () => ({ id: "home", rootPath: "/project", executionKind: "local" });
  await importCi.run(ctx, { url: runId });
  const pr = "https://github.com/acme/tools/pull/42";
  ctx.process.run = async ({ command }) =>
    command[1] === "pr"
      ? { exitCode: 0, stdout: JSON.stringify([{ url: pr, title: "Test links", isDraft: true }]), stderr: "" }
      : { exitCode: 1, stdout: "", stderr: "offline" };
  const { rows } = await list.run(ctx, {});
  expect(rows).toMatchObject([
    { id: pr, values: { title: "Test links", status: "Draft" } },
    { values: { status: "Unavailable" } },
    { id: runId, values: { status: "Saved" } },
  ]);
});

test("the palette resolves cold CI and PR status icons while keeping the saved link identity stable", async () => {
  const ctx = context();
  const url = "https://github.com/acme/palette/actions/runs/600";
  const pr = "https://github.com/acme/palette/pull/90";
  await importCi.run(ctx, { url });
  await importPr.run(ctx, { url: pr });
  let calls = 0;
  ctx.process.run = async ({ command }) => {
    calls++;
    const data = command.includes("graphql")
      ? { data: { repository: { pr90: { url: pr, state: "OPEN", isInMergeQueue: true } } } }
      : { url, status: "completed", conclusion: "failure" };
    return { exitCode: 0, stdout: JSON.stringify(data), stderr: "" };
  };
  const search = async (id: string, query: string) => {
    const provider = extension.commandPaletteResources.find((item) => item.id === id)!;
    return (await provider.query(ctx, { renderer: { rendererId: "search" }, providerId: id, query, limit: 10 }))
      .items[0];
  };
  expect(await search("ci-runs", "palette")).toMatchObject({
    id: url,
    indicator: { icon: "circle-x", label: "Failed", color: "fg.error" },
  });
  expect(await search("pull-requests", "palette")).toMatchObject({
    id: pr,
    indicator: { icon: "clock", label: "Queued", color: "fg.warning" },
  });
  expect((await search("pull-requests", "Acme/Palette #90"))?.id).toBe(pr);
  expect((await search("ci-runs", url))?.target).toEqual({ kind: "href", href: url });
  expect(calls).toBe(2);
});
