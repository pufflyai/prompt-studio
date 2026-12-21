import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import type { SessionMessage } from "pst-api-contracts";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createSessionHistoryApi } from "./session-history";

async function fixture(deps: EndpointApp["deps"], messages: SessionMessage[]) {
  const project = await deps.projectService.create({ name: "Bounded history" });
  const file = await deps.fileService.upload({
    project_id: project.id,
    file_name: "checkpoint.json",
    file_kind: "session",
    data: Buffer.from(JSON.stringify(messages)),
  });
  const session = await deps.sessionService.create({
    project_id: project.id,
    title: "Session",
    status: "completed",
    agent: "historical.fixture",
  });
  await deps.sessionService.update(session.id, { session_file_id: file.id });
  return {
    project,
    file,
    session,
    api: createSessionHistoryApi(deps, { projectId: project.id, extensionId: "test.reader" }),
  };
}
const message = (id: string, text: string): SessionMessage => ({
  id,
  role: "assistant",
  parts: [{ type: "text", text }],
  createdAt: 1000,
});

describeProjectApp("scoped history search", (setup) => {
  let deps: EndpointApp["deps"];
  setup((host) => {
    deps = host.deps;
  });
  test("returns bounded source excerpts and follows authenticated continuation without tool/reasoning text", async () => {
    const f = await fixture(deps, [
      message("1", "😀".repeat(40)),
      {
        id: "tool",
        role: "assistant",
        parts: [
          { type: "reasoning", text: "private scratch" },
          { type: "tool", tool: "read", state: { output: "tool result" } },
        ],
      },
      message("2", "last"),
    ]);
    const query = { selection: { sessionIds: [f.session.id] }, maxBytes: 9, limit: 1 };
    const first = await f.api.search(query);
    expect(first.items).toMatchObject([{ sessionId: f.session.id, messageId: "1", excerpt: "😀😀", truncated: true }]);
    const second = await f.api.search({ ...query, cursor: first.nextCursor! });
    expect(second.items).toMatchObject([{ messageId: "2", excerpt: "last" }]);
    expect(second.scannedBytes).toBeLessThanOrEqual(256 * 1024);
    expect(second.items.map((hit) => hit.excerpt).join()).not.toContain("private scratch");
  });

  test("rejects unauthorized sessions, forged cursors, changed query scope and obsolete snapshots", async () => {
    const f = await fixture(deps, [message("1", "one"), message("2", "two")]);
    const other = await deps.projectService.create({ name: "Other" });
    const denied = createSessionHistoryApi(deps, { projectId: other.id, extensionId: "test.reader" });
    const query = { selection: { sessionIds: [f.session.id] }, limit: 1 };
    await expectRejection(denied.search(query)).toThrow("Session not found");
    const first = await f.api.search(query);
    await expectRejection(f.api.search({ ...query, cursor: `${first.nextCursor}x` })).toThrow("stale_history_cursor");
    await expectRejection(f.api.search({ ...query, query: "changed", cursor: first.nextCursor! })).toThrow(
      "stale_history_cursor",
    );
    await writeFile(f.file.storage_path, JSON.stringify([message("new", "new")]));
    await expectRejection(f.api.search({ ...query, cursor: first.nextCursor! })).toThrow("stale_history_cursor");
  });

  test("reports oversized messages as partial and never materializes native history", async () => {
    const f = await fixture(deps, [message("large", "x".repeat(70_000)), message("small", "saved")]);
    const result = await f.api.search({ selection: { sessionIds: [f.session.id] } });
    expect(result.coverage).toBe("partial");
    expect(result.unavailable).toMatchObject([{ sessionId: f.session.id, code: "oversized_message" }]);
    expect(result.items).toMatchObject([{ messageId: "small", excerpt: "saved" }]);
  });

  test("search excerpts retain a late match within their UTF-8 output budget", async () => {
    const f = await fixture(deps, [message("late", `${"😀".repeat(2000)}the Needle appears here`)]);
    for (const maxBytes of [32, 128, 512]) {
      const result = await f.api.search({ selection: { sessionIds: [f.session.id] }, query: "needle", maxBytes });
      expect(result.items[0]?.excerpt).toContain("Needle");
      expect(new TextEncoder().encode(result.items[0]?.excerpt).byteLength).toBeLessThanOrEqual(maxBytes);
    }
  });

  test("reserves actual source bytes when case folding changes the match width", async () => {
    const f = await fixture(deps, [message("folded", `${"a".repeat(2000)}K`)]);
    const result = await f.api.search({ selection: { sessionIds: [f.session.id] }, query: "k", maxBytes: 32 });
    expect(result.items[0]?.excerpt).toContain("K");
    expect(new TextEncoder().encode(result.items[0]?.excerpt).byteLength).toBeLessThanOrEqual(32);
  });

  test("accepts ordered fractional-second bounds and rejects reversed ranges", async () => {
    const f = await fixture(deps, [message("within", "saved")]);
    const selection = { sessionIds: [f.session.id] };
    const result = await f.api.search({
      selection,
      createdFrom: "1970-01-01T00:00:01Z",
      createdTo: "1970-01-01T00:00:01.001Z",
    });
    expect(result.items).toMatchObject([{ messageId: "within", excerpt: "saved" }]);
    await expectRejection(
      f.api.search({
        selection,
        createdFrom: "1970-01-01T00:00:01.001Z",
        createdTo: "1970-01-01T00:00:01Z",
      }),
    ).toThrow("Choose an ordered date range.");
  });

  test("accepts zero to three fractional digits without changing inclusive date bounds", async () => {
    const f = await fixture(deps, [
      { ...message("before", "earlier"), createdAt: 999 },
      message("within", "saved"),
      { ...message("after", "later"), createdAt: 1001 },
    ]);
    const selection = { sessionIds: [f.session.id] };
    for (const fraction of ["", ".0", ".00", ".000"]) {
      const bound = `1970-01-01T00:00:01${fraction}Z`;
      const lower = await f.api.search({ selection, createdFrom: bound });
      expect(lower.items.map((hit) => hit.messageId)).toEqual(["within", "after"]);
      const upper = await f.api.search({ selection, createdTo: bound });
      expect(upper.items.map((hit) => hit.messageId)).toEqual(["before", "within"]);
      const equal = await f.api.search({ selection, createdFrom: bound, createdTo: bound });
      expect(equal.items.map((hit) => hit.messageId)).toEqual(["within"]);
    }
  });

  test("rejects submillisecond precision in either history date bound instead of rounding it", async () => {
    const f = await fixture(deps, [message("within", "saved")]);
    const selection = { sessionIds: [f.session.id] };
    for (const bounds of [
      { createdFrom: "1970-01-01T00:00:01.0001Z" },
      { createdTo: "1970-01-01T00:00:01.0001Z" },
      { createdFrom: "1970-01-01T00:00:01.0009Z", createdTo: "1970-01-01T00:00:01.0001Z" },
      { createdFrom: "1970-01-01T00:00:01.0001Z", createdTo: "1970-01-01T00:00:01.001Z" },
      { createdFrom: "1970-01-01T00:00:01Z", createdTo: "1970-01-01T00:00:01.0001Z" },
    ]) {
      await expectRejection(f.api.search({ selection, ...bounds })).toThrow(
        "History date filters support at most three fractional second digits.",
      );
    }
  });

  test("keeps a UTF-8 match for the next page when the remaining budget is too small", async () => {
    const f = await fixture(deps, [message("1", "😀"), message("2", "😀")]);
    const query = { selection: { sessionIds: [f.session.id] }, query: "😀", maxBytes: 5 };
    const page = await f.api.search(query);
    expect(page.items.map((item) => item.messageId)).toEqual(["1"]);
    const next = await f.api.search({ ...query, cursor: page.nextCursor! });
    expect(next.items).toMatchObject([{ messageId: "2", excerpt: "😀" }]);
    const tooSmall = await f.api.search({ ...query, maxBytes: 1 });
    expect(tooSmall).toMatchObject({ items: [], coverage: "partial", nextCursor: null });
  });

  test("rejects malformed or outdated continuation when a completed session resumes", async () => {
    const f = await fixture(deps, [message("1", "one"), message("2", "two")]);
    const query = { selection: { sessionIds: [f.session.id] }, limit: 1, outcome: "completed" as const };
    const first = await f.api.search(query);
    await expectRejection(f.api.search({ ...query, cursor: `${first.nextCursor}.` })).toThrow("stale_history_cursor");
    await deps.sessionService.transitionStatus(f.session.id, "in_progress");
    await expectRejection(f.api.search({ ...query, cursor: first.nextCursor! })).toThrow("stale_history_cursor");
  });
});
