import { afterEach, expect, setSystemTime, test } from "bun:test";
import type { CommandContext, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { conversationProblem } from "./conversation-problems";
import type { DeliveryTransport, SlackFileResult } from "./delivery";
import { acceptInbound, type Binding, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import type { SlackMessage } from "./slack-ingress";
import { type Connection, channelIndexes } from "./store";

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

const setup = async (slackFiles: Record<string, SlackFile>) => {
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
      projectId: "project-a",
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
              projectId: "project-a",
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
  return { storage, ctx, submitted, uploads, deleted, reads, hooks, drain, drainUntil };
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
      '- "clip.mov": not attached, unsupported file type',
      '- "huge.csv": not attached, larger than 25 MB',
      '- "event-F004": not attached, Slack did not provide the file',
      '- "data.csv": attached',
      '- "third.md": not attached, over the limit of 10 files or 50 MB per message',
      '- "README": attached',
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

test("a file in a thread reply reaches the existing session", async () => {
  const f = await setup({ F001: { name: "notes.txt", size: 5 } });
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
  await acceptInbound(f.storage, reply);
  await f.drainUntil("completed", inboundId(reply));
  expect(f.submitted.map(({ target, attachments }) => [target, attachments])).toEqual([
    [expect.objectContaining({ kind: "new" }), undefined],
    [{ kind: "existing", sessionId: "session-1" }, [{ file_id: "attachment-1" }]],
  ]);
  expect(f.submitted[1]?.prompt).toContain(
    'see attached\n\nFiles shared with this Slack message:\n- "notes.txt": attached',
  );
  expect((await readInbound(f.storage, inboundId(reply))).value?.diagnostic).toBeUndefined();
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

test("Slack rate limits delay a file as asked, then name it unavailable so the request proceeds", async () => {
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
  expect(f.submitted[0]?.prompt).toContain('- "F002": not attached, Slack did not provide the file');
  expect((await readInbound(f.storage, id)).value?.fileRetry).toBeUndefined();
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

test("the request names files shared beyond the listed references", async () => {
  const f = await setup({ F001: { name: "notes.txt", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }], extraFiles: 3 });
  await f.drainUntil("completed", inboundId(root));
  expect(f.submitted[0]?.prompt).toContain(
    '- "notes.txt": attached\n- 3 more files: not attached, over the limit of 10 files or 50 MB per message',
  );
  expect((await readInbound(f.storage, inboundId(root))).value?.diagnostic).toBe("files_unavailable");
});

test("an upload whose outcome was not saved is removed, and one that was saved is reused", async () => {
  const f = await setup({ F001: { name: "a.pdf", size: 5 } });
  await acceptInbound(f.storage, { ...root, text: "hello", files: [{ id: "F001" }] });
  const commit = f.storage.records.commitIfCurrent.bind(f.storage.records);
  let failures = 0;
  f.hooks.afterUpload = async () => {
    // The first save fails before writing. The second commits, then loses its response.
    f.storage.records.commitIfCurrent = async (group) => {
      f.storage.records.commitIfCurrent = commit;
      if (failures++ === 0) throw new Error("Storage unavailable");
      await commit(group);
      throw new Error("Response lost");
    };
  };
  await f.drainUntil("completed", inboundId(root));
  expect(f.uploads).toHaveLength(2);
  expect(f.deleted).toEqual(["attachment-1"]);
  expect(f.submitted[0]?.attachments).toEqual([{ file_id: "attachment-2" }]);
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
