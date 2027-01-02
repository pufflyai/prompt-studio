import { expect, test } from "bun:test";
import { discoverSessions } from "./session-discovery";

test("searches past linked pages, keeps the original workspace and tolerates missing folders", async () => {
  const result = await discoverSessions(
    [{ workspaceId: "missing" }, { workspaceId: "main" }, { workspaceId: "branch" }],
    async ({ workspaceId, cursor }) => {
      if (workspaceId === "missing") throw new Error("Missing");
      if (workspaceId === "main") return { sessions: [] };
      if (!cursor) return { sessions: [], nextCursor: "more" };
      return { sessions: [{ agentSessionId: "conversation" }] };
    },
    new AbortController().signal,
  );
  expect(result.sessions).toEqual([{ workspaceId: "branch", agentSessionId: "conversation" }]);
  expect(result.failures).toEqual(["Missing"]);
});

test("returns the first matches while keeping the remaining folders and their page cursors", async () => {
  const result = await discoverSessions(
    ["a", "b", "c", "d"].map((workspaceId) => ({ workspaceId })),
    async ({ workspaceId }) => ({ sessions: [{ agentSessionId: workspaceId }], nextCursor: "again" }),
    new AbortController().signal,
  );
  expect(result.sessions.map((s) => s.workspaceId)).toEqual(["a", "b", "c"]);
  expect(result.next).toEqual([
    { workspaceId: "d" },
    ...["a", "b", "c"].map((workspaceId) => ({ workspaceId, cursor: "again" })),
  ]);
});
