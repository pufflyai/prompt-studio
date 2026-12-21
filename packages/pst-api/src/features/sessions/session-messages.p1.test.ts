import { expect } from "bun:test";
import type { SessionMessage } from "pst-api-contracts";
import { testEndpoint } from "../../test-utils/test-with-app";
import { testHarnessId } from "../harnesses/test-harness-registry";
import { latestReply, persistSessionMessages } from "./session-messages";

testEndpoint(
  "checkpoints save exact complete arrays, including empty slots and an intentional empty replacement",
  async ({ deps }) => {
    const { sessionService, fileService } = deps;
    const project = await deps.projectService.create({ name: "history" });
    const session = await sessionService.create({
      project_id: project.id,
      title: "history",
      agent: testHarnessId("fake"),
    });
    const messages: SessionMessage[] = [{ id: "empty", role: "assistant", parts: [{ type: "text", text: "" }] }];
    await persistSessionMessages(session.id, messages, { sessionService, fileService });
    const saved = await sessionService.get(session.id);
    const file = await fileService.get(saved!.session_file_id!);
    expect(await Bun.file(file!.storage_path).json()).toEqual(messages);
    const complete = [
      ...messages,
      { id: "reply", role: "assistant" as const, parts: [{ type: "text" as const, text: "complete" }] },
    ];
    await persistSessionMessages(session.id, complete, { sessionService, fileService });
    expect((await sessionService.get(session.id))!.change_positions).toBeNull();
    await persistSessionMessages(session.id, complete, { sessionService, fileService }, latestReply(complete));
    expect(await Bun.file(file!.storage_path).json()).toEqual(complete);
    const reply = (await sessionService.get(session.id))!.change_positions?.reply;
    expect(reply).toMatchObject({ id: "reply", position: 1 });
    await persistSessionMessages(session.id, complete, { sessionService, fileService });
    await sessionService.update(session.id, { title: "New title" });
    expect((await sessionService.get(session.id))!.change_positions?.reply).toEqual(reply);
    const usage: SessionMessage[] = [
      {
        id: "usage1",
        role: "system",
        parts: [{ type: "token_usage", inputTokens: 10, outputTokens: 3, cacheReadTokens: 2 }],
      },
      {
        id: "usage2",
        role: "system",
        parts: [{ type: "token_usage", inputTokens: 20, outputTokens: 4, cacheWriteTokens: 5 }],
      },
    ];
    await persistSessionMessages(session.id, usage, { sessionService, fileService });
    expect((await sessionService.get(session.id))!.usage_json).toEqual({
      input_tokens: 30,
      output_tokens: 7,
      cache_read_tokens: 2,
      cache_write_tokens: 5,
    });
    await persistSessionMessages(session.id, [], { sessionService, fileService });
    expect(await Bun.file(file!.storage_path).json()).toEqual([]);
    expect((await sessionService.get(session.id))!.usage_json).toBeNull();
    expect((await sessionService.get(session.id))!.session_file_id).toBe(saved!.session_file_id);
  },
);
