import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessContext } from "@pstdio/sdk/extensions";
import { createGeminiHarness, stripWorkspaceContext } from "./harness";
import { listGeminiSessions } from "./sessions";

const id = "550e8400-e29b-41d4-a716-446655440000";
test("Gemini rejects relative selectors before starting the CLI", async () => {
  const harness = createGeminiHarness();
  const ctx = {} as HarnessContext;
  for (const agentSessionId of ["latest", "1", id.slice(0, 8)]) {
    const input = { cwd: "/repo", agentSessionId };
    await expect(harness.getMessages(ctx, input)).rejects.toThrow("UUID");
    await expect(harness.resume(ctx, input as Parameters<typeof harness.resume>[1])).rejects.toThrow("UUID");
  }
});

test("Gemini hides the private context that precedes the first prompt", () => {
  const messages = stripWorkspaceContext([
    { id: "q", role: "user", parts: [{ type: "text", text: "<session_context>internal</session_context>A question" }] },
  ]);
  expect(messages[0]?.parts[0]).toEqual({ type: "text", text: "A question" });
});
test("Gemini discovery reads only the indexed workspace without starting Gemini", async () => {
  const home = await mkdtemp(join(tmpdir(), "gemini-discovery-"));
  try {
    await Bun.write(join(home, "projects.json"), JSON.stringify({ projects: { "/repo": "repo" } }));
    const folder = join(home, "tmp", "repo");
    await Bun.write(join(folder, ".project_root"), "/repo");
    await Bun.write(
      join(folder, "chats/session-now.jsonl"),
      [
        { sessionId: id, kind: "main" },
        { type: "user", content: [{ text: `<session_context>${"x".repeat(68000)}</session_context>` }] },
        { type: "user", content: [{ text: "A question" }] },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n"),
    );
    expect((await listGeminiSessions("/repo", home)).sessions).toMatchObject([
      { agentSessionId: id, title: "A question" },
    ]);
    await Bun.write(
      join(folder, "chats/session-legacy.json"),
      JSON.stringify(
        {
          sessionId: "550e8400-e29b-41d4-a716-446655440001",
          messages: [{ type: "user", content: "Older conversation" }],
        },
        null,
        2,
      ),
    );
    expect((await listGeminiSessions("/repo", home)).sessions.map((item) => item.title)).toContain(
      "Older conversation",
    );
    expect((await listGeminiSessions("/elsewhere", home)).sessions).toEqual([]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
