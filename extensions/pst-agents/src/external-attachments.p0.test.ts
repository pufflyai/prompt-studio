import { expect, test } from "bun:test";
import { approveExternal, continueExternal, readExternal, startExternal } from "./external-targets";
import { routineFixture } from "./routine.test-fixture";

const owner = { kind: "human", principalId: "local-owner" } as const;
const gateway = {
  kind: "automation",
  commandRef: "pstdio.channels.command.supervise",
  runId: "gateway-run",
  deviceId: "device",
} as const;

test("Slack Supervisor starts and continues forward the uploaded session attachments", async () => {
  const f = await routineFixture();
  const context = (subject: typeof owner | typeof gateway) => ({
    ...f.ctx,
    invocation: { authority: { version: 1 as const, projectId: "test-project", deviceId: "device", subject } },
  });
  const installation = { agentId: f.agent.id, appId: "A123", teamId: "T123", channelId: "C123" };
  const { revision } = await approveExternal.run(context(owner), { ...installation, enabled: true });
  const request = {
    ...installation,
    revision,
    threadId: "1710000000.000001",
    bindingGeneration: 1,
    eventId: "event1",
    prompt: "Summarize the attached report",
  };
  const attachments = [{ file_id: "file-1" }, { file_id: "file-2" }];
  await startExternal.run(context(gateway), { ...request, attachments });
  await continueExternal.run(context(gateway), { ...request, eventId: "event2", attachments: [{ file_id: "file-3" }] });
  await continueExternal.run(context(gateway), { ...request, eventId: "event3", prompt: "No files" });
  expect(f.inputs.map((input) => input.attachments)).toEqual([attachments, [{ file_id: "file-3" }], undefined]);

  // A recovered receipt does not submit again, so the same uploads are never attached twice.
  await startExternal.run(context(gateway), { ...request, attachments });
  await readExternal.run(context(gateway), request);
  expect(f.inputs).toHaveLength(3);

  for (const invalid of [
    [],
    [{ file_id: "../escape" }],
    [{ file_id: "a", url: "x" }],
    "file-1",
    Array(11).fill({ file_id: "f" }),
  ]) {
    await expect(
      continueExternal.run(context(gateway), { ...request, eventId: "event4", attachments: invalid }),
    ).rejects.toThrow();
  }
  expect(f.inputs).toHaveLength(3);

  // Channels caps a request with its file list at this length.
  const limit = "p".repeat(20_000);
  await startExternal.run(context(gateway), {
    ...request,
    threadId: "1710000000.000009",
    eventId: "edge1",
    prompt: limit,
    attachments,
  });
  await continueExternal.run(context(gateway), { ...request, eventId: "edge2", prompt: limit, attachments });
  expect(f.inputs.slice(-2).map((input) => input.prompt.length)).toEqual([20_000, 20_000]);
  await expect(
    continueExternal.run(context(gateway), { ...request, eventId: "edge3", prompt: `${limit}p`, attachments }),
  ).rejects.toThrow();
});
