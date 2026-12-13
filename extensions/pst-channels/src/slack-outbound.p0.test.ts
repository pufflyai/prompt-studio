import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSlackOutbound } from "./slack-outbound";

test("the pinned adapter verifies the installation, posts one final message and keeps Slack's receipt", async () => {
  const calls: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      calls.push(method);
      if (method === "/api/auth.test") {
        return Response.json({ ok: true, team_id: "T123", user_id: "U123", is_enterprise_install: false });
      }
      const fields = await request.formData();
      expect(method).toBe("/api/chat.postMessage");
      expect(fields.get("channel")).toBe("C123");
      expect(fields.get("thread_ts")).toBeNull();
      expect(fields.get("markdown_text")).toBe("Hello from Prompt Studio");
      return Response.json({
        ok: true,
        channel: "C123",
        ts: "1710000000.000001",
        message: { text: fields.get("markdown_text") },
      });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-outbound-"));
  const options = { token: "xoxb-fake-for-loopback-only", apiUrl: new URL("api/", server.url).href, stateRoot };
  try {
    await expect(openSlackOutbound({ ...options, teamId: "T999" })).rejects.toThrow("workspace");
    const transport = await openSlackOutbound({ ...options, teamId: "T123" });
    try {
      expect(
        await transport.post({
          target: { teamId: "T999", channelId: "C123", generation: 1 },
          text: "Hello from Prompt Studio",
        }),
      ).toEqual({ kind: "rejected" });
      expect(
        await transport.post({
          target: { teamId: "T123", channelId: "C123", generation: 1 },
          text: "Hello from Prompt Studio",
        }),
      ).toEqual({ kind: "delivered", messageId: "1710000000.000001" });
    } finally {
      await transport.close();
    }
    expect(calls).toEqual(["/api/auth.test", "/api/auth.test", "/api/chat.postMessage"]);
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
}, 15_000);

test("uses the qualified Slack stream methods with the exact same recipient, thread and returned message", async () => {
  const calls: [string, Record<string, FormDataEntryValue>][] = [];
  const messageId = "1710000000.000002";
  let external = false;
  let locked = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info") {
        expect((await request.formData()).get("channel")).toBe("C123");
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: external } });
      }
      calls.push([method, Object.fromEntries(await request.formData())]);
      if (locked) return Response.json({ ok: false, error: "restricted_action_thread_locked" });
      return Response.json({ ok: true, ts: messageId });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-stream-"));
  const threadTs = "1710000000.000001";
  const target = { teamId: "T123", channelId: "C123", generation: 1, threadTs };
  try {
    const transport = await openSlackOutbound({
      teamId: target.teamId,
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      expect(
        await transport.stream!({ target, action: { kind: "start", recipientId: "U456", text: "first" } }),
      ).toEqual({
        kind: "delivered",
        messageId,
      });
      expect(await transport.stream!({ target, action: { kind: "append", messageId, text: "second" } })).toEqual({
        kind: "delivered",
        messageId,
      });
      expect(await transport.stream!({ target, action: { kind: "stop", messageId } })).toEqual({
        kind: "delivered",
        messageId,
      });
      expect(calls).toEqual([
        [
          "/api/chat.startStream",
          {
            channel: target.channelId,
            thread_ts: threadTs,
            recipient_team_id: target.teamId,
            recipient_user_id: "U456",
            markdown_text: "first",
          },
        ],
        ["/api/chat.appendStream", { channel: target.channelId, ts: messageId, markdown_text: "second" }],
        ["/api/chat.stopStream", { channel: target.channelId, ts: messageId }],
      ]);
      locked = true;
      const start = { kind: "start" as const, recipientId: "U456", text: "first" };
      expect(await transport.stream!({ target, action: start })).toEqual({ kind: "rejected" });
      const callsBeforeShare = calls.length;
      external = true;
      expect(await transport.post({ target, text: "later reply" })).toEqual({ kind: "rejected" });
      expect(await transport.stream!({ target, action: start })).toEqual({ kind: "rejected" });
      expect(await transport.stream!({ target, action: { kind: "append", messageId, text: "later" } })).toEqual({
        kind: "rejected",
      });
      expect(calls).toHaveLength(callsBeforeShare);
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});
