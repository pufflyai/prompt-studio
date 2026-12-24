import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessAttachment, HarnessContext, SessionMessage } from "@pstdio/sdk/extensions";
import { createOpencodeHarness } from "./harness";
import { acceptedPrompt, nativeMessagesResponse } from "./native-api.test-helpers";
import { messagesFromPatches, recordingSink } from "./opencode-session-poller.test-helpers";

const notesPath = join(tmpdir(), "pstdio-oc-notes.txt");
writeFileSync(notesPath, "hello notes");
const notesDataUrl = `data:text/plain;base64,${Buffer.from("hello notes").toString("base64")}`;

const ctx: HarnessContext = {
  extensionId: "pstdio.harness-open-code",
  name: "harness-open-code",
  connections: {
    ...{
      oauthStatus: async () => {
        throw new Error("No fixture connection");
      },
      callTool: async () => {
        throw new Error("No fixture connection");
      },
    },
    request: async () => {
      throw new Error("No connections are configured in this test");
    },
    stream: async function* () {
      yield { type: "end" } as const;
    },
  },
  process: {
    ...{
      spawn: () => {
        throw new Error("Unexpected process.spawn in harness fixture");
      },
    },
    run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    runOrThrow: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    spawnDetached: async () => ({}),
  },
  ...{
    targetFiles: {
      readText: async () => {
        throw new Error("Unexpected targetFiles.readText in harness fixture");
      },
    },
  },
  net: { findFreePort: async () => 0 },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
  state: { get: async () => undefined, set: async () => {}, delete: async () => {} },
};

const attachment: HarnessAttachment = {
  fileId: "file-notes",
  fileName: "notes.txt",
  mimeType: "text/plain",
  sizeBytes: 11,
  localPath: notesPath,
  url: "/v1/projects/project/session-attachments/file-notes/content",
};

const serviceOverrides = (messages: Record<string, unknown[]>) => ({
  startServer: async () => ({ running: true, url: "http://localhost:4096", dispose: async () => {} }),
  serverStore: { read: async () => null, write: async () => {}, clear: async () => {} },
  pingServer: async () => true,
  isPortOpen: async () => true,
  fetcher: async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/wait") || url.includes("/model")) return new Response(null, { status: 204 });
    const method = init?.method ?? "GET";

    if (method === "POST" && url.includes("/api/session?")) {
      messages["oc-1"] = [];
      return new Response(JSON.stringify({ data: { id: "oc-1" } }));
    }

    const postMatch = method === "POST" && url.match(/\/session\/([^/]+)\/prompt/);
    if (postMatch) {
      const id = postMatch[1]!;
      const body = JSON.parse(String(init?.body));
      const parts = [
        { type: "text", text: body.text },
        ...(body.files ?? []).map((file: { name: string; uri: string }, index: number) => ({
          type: "file",
          filename: file.name,
          url: file.uri,
          mime: "text/plain",
          fileId: body.metadata?.pstdioAttachments?.[index],
        })),
      ];
      messages[id] = [
        ...(messages[id] ?? []),
        { info: { role: "user", harnessRequestId: body.metadata?.pstdioRequestId }, parts },
        { role: "assistant", content: [{ type: "text", text: "done" }] },
      ];
      return acceptedPrompt();
    }

    const getMatch = method === "GET" && url.match(/\/session\/([^/]+)\/message/);
    if (getMatch) return nativeMessagesResponse((messages[getMatch[1]!] as never) ?? []);

    return new Response("{}", { status: 404 });
  },
});

const harness = (messages: Record<string, unknown[]>) =>
  createOpencodeHarness(
    {
      detect: async () => ({ available: true }),
      getModelsOutput: async () => "",
      pollIntervalMs: 1,
    },
    serviceOverrides(messages),
  );

const latestMessages = (patches: ReturnType<typeof recordingSink>["patches"]) => {
  return messagesFromPatches(patches);
};

const expectUserAttachment = (message: SessionMessage | undefined, text: string) => {
  expect(message?.parts).toContainEqual({ type: "text", text });
  expect(message?.parts).toContainEqual({
    type: "file",
    fileId: "file-notes",
    filename: "notes.txt",
    mediaType: "text/plain",
    url: notesDataUrl,
  });
  expect(message?.parts).not.toContainEqual(
    expect.objectContaining({ text: expect.stringContaining("<session-attachments>") }),
  );
};

describe("OpenCode session attachments", () => {
  test("a started request can be identified in a newly attached native transcript", async () => {
    const messages: Record<string, unknown[]> = {};
    const initial = recordingSink();
    const request = {
      prompt: "Check the build",
      sessionId: "host-1",
      harnessRequestId: "host-1:4",
      cwd: "/repo",
      events: initial.sink,
    };
    const first = await harness(messages).start(ctx, request);
    await first.done;

    const recovered = recordingSink();
    const again = await harness(messages).reattach!(ctx, {
      sessionId: "host-1",
      agentSessionId: first.agentSessionId!,
      cwd: "/repo",
      events: recovered.sink,
    });
    await again.done;
    expect(latestMessages(recovered.patches)[0]).toMatchObject({ role: "user", harnessRequestId: "host-1:4" });
  });

  test("start preserves submitted attachments when polling provider transcript messages", async () => {
    const messages: Record<string, unknown[]> = {};
    const { patches, sink } = recordingSink();
    const session = await harness(messages).start(ctx, {
      prompt: "Use the attachment",
      attachments: [attachment],
      sessionId: "host-1",
      cwd: "/repo",
      events: sink,
    });

    await session.done;

    expectUserAttachment(latestMessages(patches)[0], "Use the attachment");
  });

  test("resume preserves submitted attachments when polling provider transcript messages", async () => {
    const messages: Record<string, unknown[]> = {
      "oc-1": [
        { role: "user", content: [{ type: "text", text: "initial" }] },
        { role: "assistant", content: [{ type: "text", text: "ok" }] },
      ],
    };
    const { patches, sink } = recordingSink();
    const session = await harness(messages).resume(ctx, {
      agentSessionId: "oc-1",
      prompt: "Follow up with attachment",
      attachments: [attachment],
      sessionId: "host-1",
      cwd: "/repo",
      events: sink,
    });

    await session.done;

    expectUserAttachment(latestMessages(patches)[2], "Follow up with attachment");
  });
});
