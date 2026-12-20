import { afterEach, expect, setSystemTime, test } from "bun:test";
import type { CommandContext, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { readSlackMessage, type SlackMessage } from "channel-slack/src/slack-ingress";
import { conversationProblem } from "channels/src/conversation-problems";
import type { DeliveryTransport, SlackFileResult } from "channels/src/delivery";
import {
  acceptInbound,
  type Binding,
  inboundId,
  inboxIndexes,
  readInbound,
  writeBinding,
  writeInbound,
} from "channels/src/inbound-store";
import { drainInbound } from "channels/src/inbound-worker";
import { slackFilesPrompt } from "channels/src/slack-files";
import { type Connection, channelIndexes } from "channels/src/store";
import { maxRequestPromptLength } from "channels/src/thread-reply";

const MB = 1024 * 1024;
let clock = Date.now();
// Each drain pass runs a minute later so saved retry delays elapse without waiting.
const tick = (ms = 61_000) => {
  clock += ms;
  setSystemTime(new Date(clock));
};
afterEach(() => {
  setSystemTime();
  clock = Date.now();
});
const binding: Binding = {
  schema: 1,
  generation: 1,
  enabled: true,
  teamId: "T123",
  appId: "A123",
  channelId: "C123",
  senderIds: ["U123"],
  workspaceId: "workspace-a",
  harness: { harnessId: "fake-harness" },
};
const running: Connection = {
  schema: 1,
  generation: 1,
  desired: true,
  teamId: "T123",
  inboundAppId: "A123",
  workspaceId: "workspace-a",
  deviceId: "device-a",
  health: "verified",
  runId: "gateway-run",
};
const root: SlackMessage = {
  appId: "A123",
  botUserId: "U999",
  teamId: "T123",
  channelId: "C123",
  senderId: "U123",
  kind: "app_mention",
  eventId: "Ev123",
  messageTs: "1710000000.000001",
  threadTs: "1710000000.000001",
  text: "",
};

type SlackFile = { name: string; mimeType?: string | null; size: number } | "unavailable";

const setup = async (slackFiles: Record<string, SlackFile>, projectId = "project-a") => {
  const storage = createMemoryStorage({ indexes: [...channelIndexes, ...inboxIndexes] });
  await writeBinding(storage, binding);
  const submitted: SessionSubmissionInput[] = [];
  const receipts = new Map<string, SessionSubmissionReceipt>();
  const uploads: { name: string; size: number; mimeType?: string | null }[] = [];
  const deleted: string[] = [];
  const reads: string[] = [];
  const hooks = {
    busy: 0,
    beforeAdmission: async () => {},
    afterUpload: async () => {},
    respond: (_fileId: string, _maxBytes?: number): SlackFileResult | undefined => undefined,
    deleteError: undefined as Error | undefined,
  };
  const defaults = makeCommandContext({ storage, params: {} });
  const ctx: CommandContext = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId,
      sessions: {
        ...defaults.sessions,
        async uploadAttachment({ name, data, mimeType }) {
          uploads.push({ name, size: data.byteLength, mimeType });
          await hooks.afterUpload();
          const now = new Date().toISOString();
          return {
            fileId: `attachment-${uploads.length}`,
            name,
            mimeType: mimeType ?? null,
            sizeBytes: data.byteLength,
            hash: null,
            url: "",
            createdAt: now,
            updatedAt: now,
          };
        },
        getConversation: async () => ({
          session: {} as never,
          messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: "Done" }] }],
        }),
        async deleteAttachment(fileId) {
          if (hooks.deleteError) throw hooks.deleteError;
          deleted.push(fileId);
        },
        submissions: {
          async get({ key }) {
            return receipts.get(key) ?? null;
          },
          async submit(input) {
            await hooks.beforeAdmission();
            submitted.push(input);
            const sessionId = input.target.kind === "existing" ? input.target.sessionId : `session-${submitted.length}`;
            const receipt: SessionSubmissionReceipt = {
              key: input.key,
              sessionId,
              requestId: `request-${submitted.length}`,
              projectId,
              deviceId: "device-a",
              assistantMessageIds: ["reply"],
              status: "completed",
            };
            receipts.set(input.key, receipt);
            return receipt;
          },
        },
      },
    },
  });
  const transport: DeliveryTransport = {
    async post() {
      return { kind: "delivered", messageId: "1710000010.123456" };
    },
    async slackFile({ target, fileId, maxBytes }): Promise<SlackFileResult> {
      expect(target).toMatchObject({ teamId: "T123", channelId: "C123", generation: 1 });
      if (hooks.busy > 0) {
        hooks.busy--;
        return { kind: "retry" };
      }
      reads.push(maxBytes === undefined ? fileId : `${fileId}:download`);
      const response = hooks.respond(fileId, maxBytes);
      if (response) return response;
      const file = slackFiles[fileId];
      if (!file || file === "unavailable") return { kind: "unavailable" };
      const metadata = { kind: "file" as const, mimeType: null, ...file };
      return maxBytes === undefined ? metadata : { ...metadata, data: new Uint8Array(file.size) };
    },
  };
  const drain = () => drainInbound(ctx, running, transport, async () => true);
  const drainUntil = async (status: string, id: string) => {
    for (let attempt = 0; attempt < 12; attempt++) {
      if ((await readInbound(storage, id)).value?.status === status) return;
      await drain();
      tick();
    }
  };
  return { storage, ctx, transport, submitted, uploads, deleted, reads, hooks, drain, drainUntil };
};

test("supported files reach the new thread session once, and left-out files are named with a problem", async () => {
  const files = {
    F001: { name: "report.pdf", mimeType: "application/pdf", size: 20 * MB },
    F002: { name: "clip.mov", mimeType: "video/quicktime", size: 1000 },
    F003: { name: "huge.csv", size: 26 * MB },
    F004: "unavailable" as const,
    F005: { name: "data.csv", size: 20 * MB },
    F006: { name: "third.md", size: 11 * MB },
    F007: { name: "README", mimeType: "text/plain", size: 10 },
  };
  const f = await setup(files);
  const refs = [
    ...Object.keys(files).map((id) => ({ id, name: `event-${id}` })),
    ...Array.from({ length: 5 }, (_, index) => ({ id: `F10${index}`, name: `extra-${index}.txt` })),
  ];
  await acceptInbound(f.storage, { ...root, files: refs });
  const id = inboundId(root);
  f.hooks.busy = 1;
  let failAdmission = true;
  f.hooks.beforeAdmission = async () => {
    if (failAdmission) {
      failAdmission = false;
      throw new Error("Transport failed before admission");
    }
  };
  await f.drain();
  await f.drain();
  // A busy gateway leaves the file for the next pass without recording an outcome.
  expect((await readInbound(f.storage, id)).value?.attachments).toBeUndefined();
  await f.drainUntil("completed", id);

  expect(f.uploads).toEqual([
    { name: "report.pdf", size: 20 * MB, mimeType: "application/pdf" },
    { name: "data.csv", size: 20 * MB, mimeType: null },
    { name: "README", size: 10, mimeType: "text/plain" },
  ]);
  // Metadata decides before a download. Files past the tenth are never requested.
  expect(f.reads).toEqual([
    "F001",
    "F001:download",
    "F002",
    "F003",
    "F004",
    "F005",
    "F005:download",
    "F006",
    "F007",
    "F007:download",
    "F100",
    "F101",
    "F102",
  ]);
  expect(f.submitted).toHaveLength(1);
  const [request] = f.submitted;
  expect(request?.target).toMatchObject({ kind: "new" });
  expect(request?.attachments).toEqual([
    { file_id: "attachment-1" },
    { file_id: "attachment-2" },
    { file_id: "attachment-3" },
  ]);
  expect(request?.prompt).toContain("(No message text.)");
  expect(request?.prompt).toContain(
    [
      "Files shared with this Slack message:",
      '- "report.pdf": attached',
      '- "data.csv": attached',
      '- "README": attached',
      '- "clip.mov": not attached, unsupported file type',
      '- "huge.csv": not attached, larger than 25 MB',
      '- "event-F004": not attached, Slack did not provide the file',
      '- "third.md": not attached, over the limit of 10 files or 50 MB per message',
      '- "extra-0.txt": not attached, Slack did not provide the file',
      '- "extra-1.txt": not attached, Slack did not provide the file',
      '- "extra-2.txt": not attached, Slack did not provide the file',
      '- "extra-3.txt": not attached, over the limit of 10 files or 50 MB per message',
      '- "extra-4.txt": not attached, over the limit of 10 files or 50 MB per message',
    ].join("\n"),
  );
  const saved = (await readInbound(f.storage, id)).value;
  expect(saved?.diagnostic).toBe("files_unavailable");
  expect(conversationProblem(saved?.diagnostic)).toContain("files:read");
  expect(conversationProblem(saved?.diagnostic, "fr")).toContain("files:read");
  expect(f.deleted).toEqual([]);
});

test("a missing file scope reaches the agent and Conversations without blocking the message", async () => {
  const f = await setup({});
  f.hooks.respond = () => ({ kind: "unavailable", reason: "missing_scope" });
  await acceptInbound(f.storage, { ...root, text: "review", files: [{ id: "F001", name: "notes.txt" }] });
  await f.drainUntil("completed", inboundId(root));
  expect(f.submitted[0]?.prompt).toContain('"notes.txt": not attached, the Slack app needs files:read');
  const saved = (await readInbound(f.storage, inboundId(root))).value;
  expect(saved?.status).toBe("completed");
  expect(conversationProblem(saved?.diagnostic)).toContain("reinstall");
  expect(conversationProblem(saved?.diagnostic, "fr")).toContain("réinstalle");
});

test("a thread image reaches the existing session once after a temporary download failure", async () => {
  const f = await setup({ F001: { name: "image-1.png", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "<@U999> start" });
  await f.drainUntil("completed", inboundId(root));
  const reply = {
    ...root,
    kind: "message" as const,
    eventId: "Ev124",
    messageTs: "1710000001.000001",
    text: "see attached",
    files: [{ id: "F001" }],
  };
  let downloads = 0;
  f.hooks.respond = (_, maxBytes) => {
    if (maxBytes !== undefined && downloads++ === 0) return { kind: "retry" };
  };
  await acceptInbound(f.storage, reply);
  await f.drainUntil("completed", inboundId(reply));
  expect(downloads).toBe(2);
  expect(f.uploads).toHaveLength(1);
  expect(f.submitted.map(({ target, attachments }) => [target, attachments])).toEqual([
    [expect.objectContaining({ kind: "new" }), undefined],
    [{ kind: "existing", sessionId: "session-1" }, [{ file_id: "attachment-1" }]],
  ]);
  expect(f.submitted[1]?.prompt).toContain(
    'see attached\n\nFiles shared with this Slack message:\n- "image-1.png": attached',
  );
  expect((await readInbound(f.storage, inboundId(reply))).value?.diagnostic).toBeUndefined();
});

test("exhausted temporary file failures do not blame Slack rate limits", async () => {
  const f = await setup({});
  f.hooks.respond = () => ({ kind: "retry" });
  await acceptInbound(f.storage, { ...root, text: "review", files: [{ id: "F001", name: "image.png" }] });
  await f.drainUntil("completed", inboundId(root));
  expect(f.reads).toHaveLength(5);
  expect(f.submitted[0]?.prompt).toContain('"image.png": not attached, file retrieval failed after retries');
});

test("a request skipped before admission removes its uploaded files", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 }, F002: { name: "b.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }, { id: "F002" }] });
  let uploads = 0;
  f.hooks.afterUpload = async () => {
    // The binding changes once both files are uploaded but before the request is admitted.
    if (++uploads === 2) await writeBinding(f.storage, { ...binding, enabled: false });
  };
  for (let attempt = 0; attempt < 4; attempt++) await f.drain();
  const saved = (await readInbound(f.storage, inboundId(root))).value;
  expect(saved?.status).toBe("skipped");
  expect(saved?.diagnostic).toBe("binding_changed");
  expect(f.submitted).toHaveLength(0);
  expect(f.deleted).toEqual(["attachment-1", "attachment-2"]);
});

test("Slack rate limits delay a file as asked, then name it as limited so the request proceeds", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 }, F002: { name: "b.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }, { id: "F002" }] });
  const id = inboundId(root);
  let limited = 0;
  f.hooks.respond = (fileId, maxBytes) => {
    if (fileId === "F001" && maxBytes !== undefined && limited++ < 1)
      return { kind: "rateLimited", retryAfterMs: 30_000 };
    if (fileId === "F002") return { kind: "rateLimited", retryAfterMs: 30_000 };
  };
  await f.drain();
  await f.drain();
  expect(f.reads).toEqual(["F001", "F001:download"]);
  // No Slack call before the requested delay elapses.
  await f.drain();
  tick(10_000);
  await f.drain();
  expect(f.reads).toEqual(["F001", "F001:download"]);
  tick(25_000);
  await f.drain();
  expect(f.reads.slice(2)).toEqual(["F001", "F001:download", "F002"]);
  await f.drainUntil("completed", id);
  expect(f.reads.filter((read) => read === "F002")).toHaveLength(5);
  expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-1" }]);
  expect(f.submitted[0]?.prompt).toContain('- "F002": not attached, Slack limited file requests');
  expect((await readInbound(f.storage, id)).value?.fileRetry).toBeUndefined();
});

test.each([
  undefined,
  5,
])("a long Slack delay is honored in full, and one past two minutes skips the file (download: %s)", async (maxBytes) => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 }, F002: { name: "b.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }, { id: "F002" }] });
  let limited = 0;
  f.hooks.respond = (fileId, requested) => {
    if (requested !== maxBytes) return;
    if (fileId === "F001" && limited++ < 1) return { kind: "rateLimited", retryAfterMs: 90_000 };
    if (fileId === "F002") return { kind: "rateLimited", retryAfterMs: 120_001 };
  };
  await f.drain();
  await f.drain();
  const calls = f.reads.length;
  tick(80_000);
  await f.drain();
  // Not before Slack's full 90 second delay.
  expect(f.reads).toHaveLength(calls);
  tick(11_000);
  await f.drain();
  expect(f.reads.length).toBeGreaterThan(calls);
  await f.drainUntil("completed", inboundId(root));
  expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-1" }]);
  // A delay past two minutes is not retried.
  expect(f.reads.filter((read) => read.startsWith("F002"))).toHaveLength(maxBytes ? 2 : 1);
  expect(f.submitted[0]?.prompt).toContain(
    '- "b.pdf": not attached, Slack limited file requests'.replace("b.pdf", maxBytes ? "b.pdf" : "F002"),
  );
});

test("a file name cannot make a follow-up look like a mention", async () => {
  const f = await setup({ F001: { name: "<@U999> please reply.txt", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "<@U999> start" });
  await f.drainUntil("completed", inboundId(root));
  const reply = {
    ...root,
    kind: "message" as const,
    eventId: "Ev124",
    messageTs: "1710000001.000001",
    text: "thanks",
    files: [{ id: "F001" }],
  };
  await acceptInbound(f.storage, reply);
  await f.drainUntil("completed", inboundId(reply));
  expect(f.submitted[1]?.prompt).toContain("This is a follow-up in a Slack thread");
  expect(f.submitted[1]?.prompt).not.toContain("You were directly mentioned");
});

test("files past the listed references, unsupported extensionless types and later failures stay visible", async () => {
  const f = await setup({
    F001: { name: "notes.txt", size: 5 },
    F002: { name: "payload", mimeType: "application/json", size: 5 },
  });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }, { id: "F002" }], extraFiles: 3 });
  const id = inboundId(root);
  f.hooks.beforeAdmission = async () => {
    throw Object.assign(new Error("Refused"), { name: "SessionCreateRefused" });
  };
  await f.drainUntil("failed", id);
  // The extensionless JSON file is refused from metadata, before any download.
  expect(f.reads).toEqual(["F001", "F001:download", "F002"]);
  const saved = (await readInbound(f.storage, id)).value;
  expect(saved?.diagnostic).toBe("admission_refused files_unavailable");
  const problem = conversationProblem(saved?.diagnostic);
  expect(problem).toContain("harness");
  expect(problem).toContain("files:read");
  // The refused request never used its upload.
  expect(f.deleted).toEqual(["attachment-1"]);
});

test("the last left-out name is listed when it fits without a count line", () => {
  const files = [{ slackFileId: "F001", name: "a.pdf", fileId: "attachment-1", sizeBytes: 5 }];
  const extras = { extraFileNames: ["x.txt", "y.txt"] };
  const all = slackFilesPrompt(files, extras);
  expect(slackFilesPrompt(files, extras, all.length)).toBe(all);
  // One character short, the names give way to a count line within the budget.
  const short = slackFilesPrompt(files, extras, all.length - 1);
  expect(short.length).toBeLessThanOrEqual(all.length - 1);
  expect(short).toContain("- 2 more files: not attached, over the limit");
  expect(short).toContain('- "a.pdf": attached');
});

test("every file shared past the attachment limit is named while the request has room", async () => {
  const names = Array.from({ length: 101 }, (_, index) => `file${String(index).padStart(3, "0")}.txt`);
  const event = readSlackMessage(
    {
      type: "event_callback",
      team_id: "T123",
      api_app_id: "A123",
      event_id: "Ev123",
      authorizations: [{ team_id: "T123", user_id: "U999", is_bot: true }],
      event: {
        type: "app_mention",
        channel: "C123",
        user: "U123",
        ts: root.messageTs,
        text: `<@U999> ${"x".repeat(11_992)}`,
        files: names.map((name, index) => ({ id: `F${String(index).padStart(3, "0")}`, name })),
      },
    },
    { teamId: "T123", appId: "A123", botUserId: "U999" },
  );
  if (!event) throw new Error("Expected the Slack event");
  const f = await setup(
    Object.fromEntries(names.map((name, index) => [`F${String(index).padStart(3, "0")}`, { name, size: 5 }])),
  );
  await acceptInbound(f.storage, event);
  await f.drainUntil("completed", inboundId(root));
  const prompt = f.submitted[0]?.prompt ?? "";
  expect(f.submitted[0]?.attachments).toHaveLength(10);
  for (const name of names.slice(10)) expect(prompt).toContain(`- "${name}": not attached, over the limit`);
  expect(prompt).not.toContain("more files");
  expect((await readInbound(f.storage, inboundId(root))).value?.diagnostic).toBe("files_unavailable");
});

// Fails the outcome write that follows the upload, once. A lost response commits first.
const failOutcomeWrite = (f: Awaited<ReturnType<typeof setup>>, mode: "failed" | "lost") => {
  const commit = f.storage.records.commitIfCurrent.bind(f.storage.records);
  const failures = { failed: 0, lost: 0 };
  f.hooks.afterUpload = async () => {
    f.storage.records.commitIfCurrent = async (group) => {
      f.storage.records.commitIfCurrent = commit;
      failures[mode]++;
      if (mode === "lost") await commit(group);
      throw new Error(mode === "lost" ? "Response lost" : "Storage unavailable");
    };
  };
  return failures;
};

for (const mode of ["failed", "lost"] as const) {
  test(`a ${mode} save after upload is reconciled in the same pass and the upload is reused`, async () => {
    const f = await setup({ F001: { name: "a.pdf", size: 5 } });
    await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
    const failures = failOutcomeWrite(f, mode);
    while (!f.uploads.length) await f.drain();
    expect(failures[mode]).toBe(1);
    // Saved before the pass ends, so a replaced worker finds the upload in storage.
    const { value } = await readInbound(f.storage, inboundId(root));
    expect(value?.attachments).toEqual([{ slackFileId: "F001", name: "a.pdf", fileId: "attachment-1", sizeBytes: 5 }]);
    await f.drainUntil("completed", inboundId(root));
    expect(f.uploads).toHaveLength(1);
    expect(f.deleted).toEqual([]);
    expect(f.submitted).toHaveLength(1);
    expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-1" }]);
  });
}

test("another project's pass never settles an upload that this project could not save", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 } });
  const g = await setup({}, "project-b");
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
  const commitIfCurrent = f.storage.records.commitIfCurrent.bind(f.storage.records);
  f.hooks.afterUpload = async () => {
    f.storage.records.commitIfCurrent = async () => null;
  };
  while (!f.uploads.length) await f.drain();
  f.storage.records.commitIfCurrent = commitIfCurrent;
  f.hooks.afterUpload = async () => {};
  expect((await readInbound(f.storage, inboundId(root))).value?.attachments).toBeUndefined();
  // The shared backend worker drains the other project with an empty inbox.
  await g.drain();
  expect(g.deleted).toEqual([]);
  await f.drainUntil("completed", inboundId(root));
  expect(f.uploads).toHaveLength(1);
  expect(f.deleted).toEqual([]);
  expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-1" }]);
});

test("a failed cleanup stays queued until the host removes the upload or reports it in use", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 }, F002: { name: "b.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }, { id: "F002" }] });
  let uploads = 0;
  f.hooks.afterUpload = async () => {
    if (++uploads === 2) await writeBinding(f.storage, { ...binding, enabled: false });
  };
  f.hooks.deleteError = new Error("Host unavailable");
  await f.drainUntil("skipped", inboundId(root));
  // Far more failures than the old limit, with backoff of up to an hour between attempts.
  for (let pass = 0; pass < 8; pass++) {
    await f.drain();
    tick(60 * 60 * 1000);
  }
  expect(f.deleted).toEqual([]);
  f.hooks.deleteError = undefined;
  await f.drain();
  expect(f.deleted).toEqual(["attachment-1", "attachment-2"]);
  await f.drain();
  expect(f.deleted).toHaveLength(2);

  const g = await setup({ F001: { name: "a.pdf", size: 5 } });
  await acceptInbound(g.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
  g.hooks.afterUpload = async () => {
    await writeBinding(g.storage, { ...binding, enabled: false });
  };
  g.hooks.deleteError = new Error("Session attachment is already submitted.");
  await g.drainUntil("skipped", inboundId(root));
  g.hooks.deleteError = undefined;
  await g.drain();
  // The host reported the upload in use, so it is never deleted.
  expect(g.deleted).toEqual([]);
});

test("an upload whose outcome could not be saved is reused on the next pass, not uploaded again", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
  await f.drain();
  const { value: event } = await readInbound(f.storage, inboundId(root));
  if (!event) throw new Error("Expected the request");
  const commitIfCurrent = f.storage.records.commitIfCurrent.bind(f.storage.records);
  const commit = f.storage.records.commit.bind(f.storage.records);
  f.hooks.deleteError = new Error("Host unavailable");
  f.hooks.afterUpload = async () => {
    // Another writer changes the request, then storage refuses every save in this pass.
    await writeInbound(f.storage, (await readInbound(f.storage, event.id)).record, { ...event, priorSessionId: "x" });
    f.storage.records.commitIfCurrent = async () => null;
    f.storage.records.commit = async () => ({ state: "refused" }) as never;
  };
  await f.drain();
  f.storage.records.commitIfCurrent = commitIfCurrent;
  f.storage.records.commit = commit;
  f.hooks.afterUpload = async () => {};
  f.hooks.deleteError = undefined;
  await f.drainUntil("completed", inboundId(root));
  expect(f.uploads).toHaveLength(1);
  expect(f.deleted).toEqual([]);
  expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-1" }]);
});

test("an unsaved upload is removed once its request ends, after deletion and queueing recover", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
  await f.drain();
  const commitIfCurrent = f.storage.records.commitIfCurrent.bind(f.storage.records);
  const commit = f.storage.records.commit.bind(f.storage.records);
  f.hooks.deleteError = new Error("Host unavailable");
  f.hooks.afterUpload = async () => {
    await writeBinding(f.storage, { ...binding, enabled: false });
    f.storage.records.commitIfCurrent = async () => null;
  };
  await f.drain();
  f.storage.records.commitIfCurrent = commitIfCurrent;
  // The request ends, but the cleanup queue cannot be saved yet.
  f.storage.records.commit = async () => ({ state: "refused" }) as never;
  await f.drain();
  expect((await readInbound(f.storage, inboundId(root))).value?.status).toBe("skipped");
  f.storage.records.commit = commit;
  await f.drain();
  tick();
  f.hooks.deleteError = undefined;
  await f.drain();
  expect(f.deleted).toEqual(["attachment-1"]);
  expect(f.uploads).toHaveLength(1);
});

test("a full message with many long file names stays within the Supervisor prompt limit", async () => {
  const names = Array.from({ length: 50 }, (_, index) => `${"n".repeat(112)}-${String(index).padStart(2, "0")}.mov`);
  const files = Object.fromEntries(
    names.map((name, index) => [`F${String(index).padStart(3, "0")}`, { name, size: 5 }]),
  );
  const f = await setup(files);
  const refs = names.slice(0, 20).map((name, index) => ({ id: `F${String(index).padStart(3, "0")}`, name }));
  await acceptInbound(f.storage, { ...root, text: "x".repeat(12_000), files: refs, extraFileNames: names.slice(20) });
  await f.drainUntil("completed", inboundId(root));
  const prompt = f.submitted[0]?.prompt ?? "";
  const request = prompt.slice(prompt.indexOf("\n\n") + 2);
  expect(request.length).toBeLessThanOrEqual(maxRequestPromptLength);
  expect(request.length).toBeGreaterThan(maxRequestPromptLength - 300);
  expect(prompt).toMatch(/- \d+ more files: not attached, over the limit/);
});

test("replacing the source during file metadata lookup prevents the download", async () => {
  const { storage, transport, drain, submitted } = await setup({});
  const calls: string[] = [];
  transport.slackFile = async ({ eventId, fileId, maxBytes }) => {
    calls.push([eventId, fileId, maxBytes].join("/"));
    await writeBinding(storage, { ...binding, generation: 2 });
    return { kind: "file", name: "file.txt", size: 1, mimeType: "text/plain" };
  };
  await acceptInbound(storage, { ...root, files: [{ id: "F001" }] });
  for (let i = 0; i < 4; i++) await drain();
  expect(calls).toEqual([`${root.eventId}/F001/`]);
  expect(submitted).toHaveLength(0);
});

test("the same file ID in two messages uses each originating event", async () => {
  const { storage, transport, drainUntil } = await setup({});
  const calls: string[] = [];
  transport.slackFile = async ({ eventId, fileId }) => {
    calls.push([eventId, fileId].join("/"));
    return { kind: "unavailable" };
  };
  for (const event of [root, { ...root, eventId: "Ev456", messageTs: "1710000002.000001" }]) {
    await acceptInbound(storage, { ...event, files: [{ id: "F001" }] });
    await drainUntil("completed", inboundId(event));
  }
  expect(calls).toEqual(["Ev123/F001", "Ev456/F001"]);
});
