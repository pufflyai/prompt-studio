import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gatewayStream } from "./gateway-protocol";
import { gatewayRequests, gatewayWritePermissions, serveGatewayPost } from "./gateway-transport";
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
  let isPrivate = true;
  let botUserId = "U123";
  let writeError: string | undefined;
  let onAudienceLookup = () => {};
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: botUserId });
      if (method === "/api/conversations.info") {
        expect((await request.formData()).get("channel")).toBe("C123");
        onAudienceLookup();
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: external, is_private: isPrivate } });
      }
      calls.push([method, Object.fromEntries(await request.formData())]);
      if (writeError) return Response.json({ ok: false, error: writeError });
      return Response.json({ ok: true, ts: messageId });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-stream-"));
  const threadTs = "1710000000.000001";
  const target = { teamId: "T123", channelId: "C123", generation: 1, threadTs, botUserId: "U123" };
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
      isPrivate = false;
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
      writeError = "restricted_action_thread_locked";
      const start = { kind: "start" as const, recipientId: "U456", text: "first" };
      expect(await transport.stream!({ target, action: start })).toEqual({ kind: "rejected" });
      for (const rejection of [
        "channel_type_not_supported",
        "cannot_reply_to_message",
        "restricted_action_read_only_channel",
      ]) {
        writeError = rejection;
        expect(await transport.stream!({ target, action: start })).toEqual({ kind: "rejected" });
      }
      writeError = "message_not_in_streaming_state";
      expect(await transport.stream!({ target, action: { kind: "append", messageId, text: "late" } })).toEqual({
        kind: "rejected",
      });

      const address = { teamId: target.teamId, generation: target.generation };
      const readChild = gatewayStream();
      const readHost = gatewayStream();
      const permissions = gatewayWritePermissions(address, (frame) => {
        for (const value of readHost(frame)) client.receive(value);
      });
      const client = gatewayRequests(address, async (frame) => {
        for (const value of readChild(frame)) {
          if (!permissions.receive(value)) {
            client.receive(await serveGatewayPost(address, transport, value, permissions.check));
          }
        }
      });
      let permitted = true;
      const authorize = async () => permitted;
      onAudienceLookup = () => {
        permitted = false;
      };
      writeError = undefined;
      const beforeRevocation = calls.length;
      expect(await client.post({ target, text: "final or multipart reply", authorize })).toEqual({
        kind: "accessDenied",
      });
      permitted = true;
      expect(await client.stream!({ target, action: start, authorize })).toEqual({ kind: "accessDenied" });
      expect(calls).toHaveLength(beforeRevocation);
      onAudienceLookup = () => {};
      permitted = true;
      expect(await client.stream!({ target, action: start, authorize })).toEqual({ kind: "delivered", messageId });
      client.close();
      permissions.close();

      const callsBeforeShare = calls.length;
      const { botUserId: _originalBot, ...legacyTarget } = target;
      expect(await transport.post({ target: legacyTarget, text: "previously queued reply" })).toEqual({
        kind: "accessDenied",
      });
      external = true;
      expect(await transport.post({ target, text: "later reply" })).toEqual({ kind: "rejected" });
      expect(await transport.stream!({ target, action: start })).toEqual({ kind: "rejected" });
      expect(await transport.stream!({ target, action: { kind: "append", messageId, text: "later" } })).toEqual({
        kind: "rejected",
      });
      expect(calls).toHaveLength(callsBeforeShare);
      external = false;
      botUserId = "U789";
      const restarted = await openSlackOutbound({
        teamId: target.teamId,
        token: "xoxb-other-bot-for-loopback-only",
        apiUrl: new URL("api/", server.url).href,
        stateRoot: join(stateRoot, "restart"),
      });
      try {
        expect(await restarted.audience!({ ...target, generation: 2 })).toBe(false);
        expect(
          await restarted.stream!({ target: { ...target, generation: 2 }, action: { kind: "stop", messageId } }),
        ).toEqual({ kind: "accessDenied" });
        expect(calls).toHaveLength(callsBeforeShare);
      } finally {
        await restarted.close();
      }
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("disconnect defers outstanding and late permission checks without sending another challenge", async () => {
  const frames: Uint8Array[] = [];
  const permissions = gatewayWritePermissions({ teamId: "T123", generation: 1 }, (frame) => frames.push(frame));
  const outstanding = permissions.check(crypto.randomUUID());
  permissions.close();
  expect(await outstanding).toBe("pending");
  expect(await permissions.check(crypto.randomUUID())).toBe("pending");
  expect(frames).toHaveLength(1);
});

test("the gateway downloads only Slack-hosted files with its bot token and within host, size, time and redirect limits", async () => {
  const token = "xoxb-fake-for-loopback-only";
  const body = new Uint8Array(70_000).map((_, index) => index % 251);
  const downloads: { path: string; authorization: string | null }[] = [];
  const files: Record<string, Record<string, unknown>> = {};
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (url.pathname === "/api/files.info") {
        const id = String((await request.formData()).get("file"));
        return files[id]
          ? Response.json({ ok: true, file: files[id] })
          : Response.json({ ok: false, error: "file_not_found" });
      }
      downloads.push({ path: url.pathname, authorization: request.headers.get("authorization") });
      if (url.pathname === "/redirect") return Response.redirect(new URL("/download", request.url).href, 302);
      if (url.pathname === "/sign-in")
        return new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } });
      if (url.pathname === "/slow") return new Response(new ReadableStream({ start() {} }));
      return new Response(body);
    },
  });
  const origin = new URL(server.url).origin;
  const hosted = (id: string, path: string, extra: Record<string, unknown> = {}) => {
    files[id] = {
      id,
      name: "report.pdf",
      mimetype: "application/pdf; charset=binary",
      size: body.length,
      mode: "hosted",
      url_private_download: `${origin}${path}`,
      ...extra,
    };
  };
  hosted("F100", "/download");
  hosted("F101", "/redirect");
  hosted("F102", "/sign-in");
  hosted("F103", "/slow");
  hosted("F104", "/download", { url_private_download: "https://attacker.example/download" });
  hosted("F105", "/download", { mode: "tombstone" });
  hosted("F106", "/download", { mode: "external", is_external: true });
  hosted("F107", "/download", { size: body.length - 1 });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-files-"));
  const transport = await openSlackOutbound({
    token,
    teamId: "T123",
    stateRoot,
    apiUrl: new URL("api/", server.url).href,
    files: { origin, timeoutMs: 300 },
  });
  const target = { teamId: "T123", channelId: "C123", generation: 1 };
  const read = (fileId: string, maxBytes?: number) => transport.slackFile?.({ target, fileId, maxBytes });
  try {
    expect(await read("F100")).toEqual({ kind: "file", name: "report.pdf", mimeType: "application/pdf", size: 70_000 });
    expect(downloads).toEqual([]);
    const downloaded = await read("F100", body.length);
    expect(downloaded?.kind === "file" && Buffer.from(downloaded.data ?? []).equals(Buffer.from(body))).toBe(true);
    expect(downloads).toEqual([{ path: "/download", authorization: `Bearer ${token}` }]);
    expect(await read("F100", body.length - 1)).toEqual({ kind: "unavailable" });
    for (const id of ["F101", "F102", "F103", "F104", "F105", "F106", "F107", "F999"]) {
      expect({ id, result: await read(id, body.length) }).toEqual({ id, result: { kind: "unavailable" } });
    }
    expect(await transport.slackFile?.({ target: { ...target, teamId: "T999" }, fileId: "F100" })).toEqual({
      kind: "unavailable",
    });
    // The redirect target was never requested, and the token never left the Slack file origin.
    expect(downloads.map(({ path }) => path)).toEqual(["/download", "/redirect", "/sign-in", "/slow", "/download"]);
  } finally {
    await transport.close();
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
}, 15_000);
