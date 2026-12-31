import { expect, test } from "bun:test";
import type { SessionMessage } from "pst-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

test("import reads native history once, rejects duplicate owners and resumes the same conversation", async () => {
  const history: SessionMessage[] = [
    { id: "q", role: "user", parts: [{ type: "text", text: "Remember blue" }] },
    { id: "a", role: "assistant", parts: [{ type: "text", text: "OK" }] },
  ];
  const resumed: string[] = [];
  const roots: (string | undefined)[] = [];
  const harness = createTestHarnessRecord("external", {
    provider: {
      listSessions: (_ctx, input) => ({
        sessions: [
          { agentSessionId: "OtherSession", title: "Another" },
          { agentSessionId: "abcd1234-1111-4444-8888-123456789abc", title: "Remember blue" },
        ],
        nextCursor: input.cursor ? undefined : "page2",
      }),
      getMessages: (_ctx, input) => {
        if (input.agentSessionId === "large")
          return [
            {
              role: "assistant",
              id: "tool",
              parts: [
                {
                  type: "tool",
                  tool: "log",
                  callId: "log1",
                  status: "completed",
                  state: { status: "completed", output: "x".repeat(1024 * 1024) },
                },
              ],
            },
          ];
        if (input.agentSessionId === "missing") return [];
        if (input.agentSessionId === "malformed") return [{ ...history[0]!, createdAt: Number.NaN }];
        roots.push(input.cwd);
        return history;
      },
      resume: (_ctx, input) => {
        resumed.push(input.agentSessionId);
        return { agentSessionId: input.agentSessionId, done: Promise.resolve({ status: "completed" }), stop: () => {} };
      },
    },
  });
  const handle = await createTestApp({ harnessRegistry: createTestHarnessRegistry([harness]) });
  try {
    const post = (url: string, body: unknown) =>
      handle.app.request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const project = (await (await post("/v1/projects", folderProjectInput({ name: "External" }))).json()) as {
      id: string;
    };
    const agent = testHarnessId("external");
    const run = (agentSessionId: string) =>
      post("/v1/sessions/import-native", { projectId: project.id, agent, agentSessionId });
    expect((await run("../escape")).status).toBe(400);
    expect((await run("missing")).status).toBe(404);
    expect((await run("malformed")).status).toBe(400);
    expect(await handle.deps.sessionService.hasAgentSession(agent, "malformed")).toBe(false);
    const nativeId = "abcd1234-1111-4444-8888-123456789abc";
    const list = async (cursor?: string) =>
      (await post("/v1/sessions/list-native", { projectId: project.id, agent, cursor })).json();
    expect(await list()).toMatchObject({
      sessions: [{ title: "Another" }, { title: "Remember blue" }],
      nextCursor: "page2",
    });
    const response = await run(nativeId.toUpperCase());
    expect(response.status).toBe(201);
    const session = (await response.json()) as { id: string; workspaceId: string };
    expect(session).toMatchObject({ agent, agentSessionId: nativeId, status: "completed", title: "Remember blue" });
    expect((await run(nativeId)).status).toBe(409);
    expect(roots).toEqual([(await handle.deps.workspaceService.get(session.workspaceId))!.root_path!]);
    const conversation = await handle.app.request(`/v1/sessions/${session.id}/conversation`);
    expect(await conversation.json()).toMatchObject({ messages: history });
    expect((await post(`/v1/sessions/${session.id}/follow-up`, { prompt: "What color?" })).status).toBe(200);
    for (let i = 0; i < 100 && !resumed.length; i++) await Bun.sleep(10);
    expect(resumed).toEqual([nativeId]);
    expect((await post(`/v1/sessions/${session.id}/archive`, {})).status).toBe(200);
    expect((await run(nativeId)).status).toBe(409);
    expect(await list("page2")).toEqual({ sessions: [{ agentSessionId: "OtherSession", title: "Another" }] });
    const large = await run("large");
    expect(large.status).toBe(201);
    const saved = await handle.deps.sessionService.get(((await large.json()) as { id: string }).id);
    const checkpoint = await handle.deps.fileService.get(saved!.session_file_id!);
    expect(Bun.file(checkpoint!.storage_path).size).toBeLessThan(270000);
    const imports = await Promise.all([run("OtherSession"), run("OtherSession")]);
    expect(imports.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await handle.deps.sessionService.listByAgentSession(agent, "OtherSession")).toHaveLength(1);
  } finally {
    await handle.close();
  }
});
