import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripWorkspaceContext } from "./harness";
import { listGeminiSessions } from "./sessions";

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
        { sessionId: "external", kind: "main" },
        { type: "user", content: [{ text: "<session_context>internal" }] },
        { type: "user", content: [{ text: "A question" }] },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n"),
    );
    expect((await listGeminiSessions("/repo", home)).sessions).toMatchObject([
      { agentSessionId: "external", title: "A question" },
    ]);
    expect((await listGeminiSessions("/elsewhere", home)).sessions).toEqual([]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
