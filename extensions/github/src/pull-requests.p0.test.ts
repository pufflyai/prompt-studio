import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { catalogIds } from "./catalog";
import { githubStorage } from "./github-storage.fixture";
import { parseRun } from "./identity";
import { importPullRequest, parsePullRequest, readPullRequests } from "./pull-requests";

test("PR identity includes host and repository and ignores URL decorations", () => {
  expect(parsePullRequest("https://github.com/Acme/Tools/pull/12/files?x=1#review")).toEqual({
    id: "https://github.com/acme/tools/pull/12",
    host: "github.com",
    repository: "acme/tools",
    number: 12,
  });
  expect(parsePullRequest("https://github.com/acme/other/pull/12")?.id).not.toBe(
    parsePullRequest("https://github.com/acme/tools/pull/12")?.id,
  );
  expect(parsePullRequest("https://github.com/acme/tools/pull/2147483648")).toBeNull();
  expect(parseRun("https://github.com/acme/tools/actions/runs/2147483648")?.number).toBe(2147483648);
  expect(parsePullRequest("https://github.com/acme/tools/issues/12")).toBeNull();
  expect(parsePullRequest("http://github.com/Acme/Tools/pull/0012")?.id).toBe("https://github.com/acme/tools/pull/12");
});

test("imports reuse a project resource and unavailable reads never return cached merge evidence", async () => {
  const ctx = makeCommandContext({ storage: githubStorage(), params: {} });
  const first = await importPullRequest(ctx, "https://github.com/Acme/Tools/pull/12");
  expect(await importPullRequest(ctx, `${first.id}/files`)).toEqual(first);
  expect(await Array.fromAsync(catalogIds(ctx.storage, "pull-requests"))).toHaveLength(1);
  let calls = 0;
  ctx.process.run = async () => {
    calls++;
    return {
      exitCode: 0,
      stdout: JSON.stringify({
        state: "MERGED",
        headRefOid: "head",
        baseRefName: "main",
        mergeCommit: { oid: "merge" },
      }),
      stderr: "",
    };
  };
  expect(await readPullRequests(ctx, [first.id, first.id])).toHaveLength(1);
  expect(calls).toBe(1);
  ctx.process.run = async () => {
    throw new Error("offline");
  };
  expect(await readPullRequests(ctx, [first.id])).toEqual([{ id: first.id, error: expect.any(String) }]);
  expect(await Array.fromAsync(catalogIds(ctx.storage, "pull-requests"))).toHaveLength(1);
});

test("new catalog identities publish one discovery change after persistence", async () => {
  const storage = githubStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const changes: { id: string; payload: unknown }[] = [];
  const url = "https://github.com/acme/tools/pull/12";
  const emit = ctx.events.emit;
  ctx.events.emit = async (event, payload) => {
    expect(await Array.fromAsync(catalogIds(storage, "pull-requests"))).toContain(url);
    changes.push({ id: typeof event === "string" ? event : event.id, payload });
    return emit(event, payload);
  };
  await Promise.all([importPullRequest(ctx, url), importPullRequest(ctx, url)]);
  expect(changes).toEqual([{ id: "pull-requests.changed", payload: { id: url } }]);
});

test("concurrent evidence commands share the provider's eight-process limit", async () => {
  const ctx = makeCommandContext({ storage: githubStorage(), params: {} });
  let active = 0;
  let peak = 0;
  let calls = 0;
  ctx.process.run = async () => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    try {
      await Bun.sleep(2);
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({ headRefOid: "head", state: "OPEN", baseRefName: "main" }),
      };
    } finally {
      active--;
    }
  };
  await Promise.all(
    ["first", "second"].map((repo) =>
      readPullRequests(
        ctx,
        Array.from({ length: 16 }, (_, index) => `https://github.com/acme/${repo}/pull/${index + 1}`),
      ),
    ),
  );
  expect(calls).toBe(32);
  expect(peak).toBeLessThanOrEqual(8);
});

test("GitHub discovery reaches imports after the first page", async () => {
  const storage = githubStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  for (let i = 1; i <= 103; i++) await importPullRequest(ctx, `https://github.com/acme/tools/pull/${i}`);
  const ids = await Array.fromAsync(catalogIds(storage, "pull-requests"));
  expect(new Set(ids).size).toBe(103);
  expect(await Array.fromAsync(catalogIds(storage, "ci-runs"))).toEqual([]);
});
