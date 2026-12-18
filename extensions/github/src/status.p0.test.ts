import { expect, jest, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "./cli.fixture";
import { resolvePrs, resolveRuns } from "./commands";

const context = () =>
  makeCommandContext({ storage: createMemoryStorage(), params: {}, overrides: { extensionId: "pstdio.github" } });
const refs = (type: string, ids: number[]) =>
  ids.map((n) => ({
    type,
    id: `https://github.com/acme/items/${type === "ci-run" ? "actions/runs" : "pull"}/${n}`,
    extensionId: "pstdio.github",
  }));

test("run icons reflect conclusions and distinguish running, waiting and unavailable runs", async () => {
  const ctx = context();
  const resources = refs("ci-run", [1, 2, 3, 4, 5, 6]);
  ctx.process.run = async ({ command }) => {
    const index = resources.findIndex((r) => command.includes(`repos/${r.id.split("github.com/")[1]}`));
    const status = ["completed", "completed", "in_progress", "queued", "completed", "completed"][index];
    const conclusion = ["success", "failure", null, null, "cancelled", "failure"][index];
    return {
      exitCode: 0,
      stdout: JSON.stringify({
        url: index === 5 ? "https://github.com/acme/items/actions/runs/50" : resources[index]?.id,
        status,
        conclusion,
      }),
      stderr: "",
    };
  };
  const items = await resolveRuns.run(ctx, { resources });
  expect(items.map((x) => x.resource.icon)).toEqual([
    "circle-check",
    "circle-x",
    "loader-circle",
    "clock",
    "circle-stop",
    "workflow",
  ]);
  expect(items[0]?.resource).toMatchObject({
    label: "CI 1 · acme/items",
    iconLabel: "Succeeded",
    iconColor: "fg.success",
  });
  expect(items[1]?.resource).toMatchObject({ iconLabel: "Failed", iconColor: "fg.error" });
  expect(items.map((x) => x.target.href)).toEqual(resources.map((r) => r.id));
});

test("PRs use actual queue membership, review decisions and final states in a single repository read", async () => {
  const ctx = context();
  const resources = refs("pull-request", [10, 11, 12, 13, 14, 15, 16, 17]);
  const states = [
    { isInMergeQueue: true, reviewDecision: "APPROVED" },
    { reviewDecision: "CHANGES_REQUESTED" },
    { state: "MERGED", isInMergeQueue: true },
    { state: "CLOSED", reviewDecision: "CHANGES_REQUESTED" },
    { isDraft: true },
    { reviewDecision: "APPROVED" },
    { reviewDecision: "REVIEW_REQUIRED" },
    {},
  ];
  let calls = 0;
  ctx.process.run = async ({ command }) => {
    calls++;
    expect(command.join(" ")).toContain("isInMergeQueue");
    const repository = Object.fromEntries(
      resources.map((ref, i) => [`pr${10 + i}`, { url: ref.id, state: "OPEN", ...states[i] }]),
    );
    return { exitCode: 0, stdout: JSON.stringify({ data: { repository } }), stderr: "" };
  };
  const items = await resolvePrs.run(ctx, { resources });
  expect(items[0]?.resource).toMatchObject({
    label: "#10 · Queued · acme/items",
    icon: "clock",
    iconColor: "fg.warning",
    iconLabel: "Queued",
  });
  expect(items.map((x) => x.resource.label?.split(" · ")[1])).toEqual([
    "Queued",
    "Changes requested",
    "Merged",
    "Closed",
    "Draft",
    "Approved",
    "Review required",
    "Open",
  ]);
  expect(items[1]?.resource).toMatchObject({
    iconColor: "fg.error",
    metadata: { reviewDecision: "CHANGES_REQUESTED" },
  });
  expect(items.map((x) => x.target.href)).toEqual(resources.map((r) => r.id));
  expect(calls).toBe(1);
});

test("a failed status read keeps offline links usable without reusing a saved verdict", async () => {
  const ctx = context();
  ctx.process.run = async () => {
    throw Error("offline");
  };
  const resources = refs("pull-request", [20]).map((ref) => ({ ...ref, icon: "git-merge", label: "Merged" }));
  const [entry] = await resolvePrs.run(ctx, { resources });
  expect(entry).toMatchObject({
    resource: { label: "#20 · acme/items", icon: "git-pull-request" },
    target: { kind: "href", href: resources[0]?.id },
  });
});

test("concurrent resolutions share status reads within a project, never across projects", async () => {
  const resources = refs("ci-run", [84]);
  const ctx = context();
  let calls = 0;
  ctx.process.run = async () => {
    calls++;
    await Bun.sleep(1);
    return {
      exitCode: 0,
      stdout: JSON.stringify({ url: resources[0]?.id, status: "completed", conclusion: "success" }),
      stderr: "",
    };
  };
  await Promise.all([resolveRuns.run(ctx, { resources }), resolveRuns.run(ctx, { resources })]);
  await resolveRuns.run(ctx, { resources });
  expect(calls).toBe(1);
  const other = makeCommandContext({
    storage: createMemoryStorage(),
    params: {},
    projectId: "unrelated",
    overrides: { extensionId: "pstdio.github" },
  });
  other.process.run = async () => ({ exitCode: 1, stdout: "", stderr: "offline" });
  expect((await resolveRuns.run(other, { resources }))[0]?.resource.icon).toBe("workflow");
});

test("resolved resources stay live through a failed lookup and pick up a new result on the next refresh", async () => {
  const ctx = context();
  const resources = refs("ci-run", [94]);
  let result = "in_progress";
  ctx.process.run = async () => ({
    exitCode: result === "offline" ? 1 : 0,
    stdout: JSON.stringify({
      url: resources[0]!.id,
      status: result,
      conclusion: result === "completed" ? "failure" : null,
    }),
    stderr: "",
  });
  const read = async () => (await resolveRuns.run(ctx, { resources }))[0]!.resource;
  jest.useFakeTimers();
  try {
    expect(await read()).toMatchObject({ iconLabel: "Running", metadata: { liveStatus: true } });
    result = "offline";
    jest.advanceTimersByTime(30_000);
    expect(await read()).toMatchObject({ icon: "workflow", metadata: { liveStatus: true } });
    result = "completed";
    jest.advanceTimersByTime(30_000);
    expect(await read()).toMatchObject({ iconLabel: "Failed", metadata: { liveStatus: true } });
  } finally {
    jest.useRealTimers();
  }
});

test("a valid status survives another lookup finishing across the expiry boundary", async () => {
  const ctx = context();
  const resources = refs("ci-run", [95, 96]);
  let calls = 0;
  ctx.process.run = async () => {
    const url = resources[calls++]!.id;
    if (calls === 2) jest.advanceTimersByTime(1_000);
    return { exitCode: 0, stdout: JSON.stringify({ url, status: "completed", conclusion: "success" }), stderr: "" };
  };
  jest.useFakeTimers();
  try {
    await resolveRuns.run(ctx, { resources: resources.slice(0, 1) });
    jest.advanceTimersByTime(19_500);
    const page = await resolveRuns.run(ctx, { resources });
    expect(page.map((item) => item.resource.icon)).toEqual(["circle-check", "circle-check"]);
    expect(calls).toBe(2);
  } finally {
    jest.useRealTimers();
  }
});

test("runs deferred by the shared deadline go first on the next refresh", async () => {
  const ctx = context();
  const resources = refs(
    "ci-run",
    Array.from({ length: 20 }, (_, i) => 200 + i),
  );
  const seen = new Set<string>();
  let calls = 0;
  ctx.process.run = async ({ command }) => {
    const ref = resources.find((r) => command.includes(`repos/${r.id.split("github.com/")[1]}`))!;
    seen.add(ref.id);
    if (++calls % 8 === 0) jest.advanceTimersByTime(3600);
    return {
      exitCode: 0,
      stdout: JSON.stringify({ url: ref.id, status: "completed", conclusion: "success" }),
      stderr: "",
    };
  };
  jest.useFakeTimers();
  try {
    for (let i = 0; i < 3; i++) {
      await resolveRuns.run(ctx, { resources });
      jest.advanceTimersByTime(30000);
    }
    expect(seen.size).toBe(resources.length);
  } finally {
    jest.useRealTimers();
  }
});
