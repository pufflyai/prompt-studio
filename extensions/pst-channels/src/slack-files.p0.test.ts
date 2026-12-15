import { expect, test } from "bun:test";
import type { CommandContext, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { conversationProblem } from "./conversation-problems";
import type { DeliveryTransport, SlackFileResult } from "./delivery";
import { acceptInbound, type Binding, inboundId, inboxIndexes, readInbound, writeBinding } from "./inbound-store";
import { drainInbound } from "./inbound-worker";
import type { SlackMessage } from "./slack-ingress";
import { type Connection, channelIndexes } from "./store";

const MB = 1024 * 1024;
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
      const file = slackFiles[fileId];
      if (!file || file === "unavailable") return { kind: "unavailable" };
      const metadata = { kind: "file" as const, mimeType: null, ...file };
      return maxBytes === undefined ? metadata : { ...metadata, data: new Uint8Array(file.size) };
    },
  };
  const drain = () => drainInbound(ctx, running, transport, async () => true);
  const drainUntil = async (status: string, id: string) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      if ((await readInbound(storage, id)).value?.status === status) return;
      await drain();
    }
  };
  return { storage, submitted, uploads, deleted, reads, hooks, drain, drainUntil };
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
