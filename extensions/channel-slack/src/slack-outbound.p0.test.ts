import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebClient } from "@slack/web-api";
import type { DeliveryTransport, PostResult } from "./delivery";
import { gatewayIngress, readGatewayIngress } from "./gateway-ingress";
import { gatewayWritePermissions } from "./gateway-permissions";
import { gatewayStream } from "./gateway-protocol";
import { reactionWarning, receiveReactions, retryCleanup } from "./gateway-reactions";
import { gatewayRequests, serveGatewayPost } from "./gateway-transport";
import { gatewayInput } from "./gateway-uploads";
import { migrateMarkers, reactionMarkers } from "./reaction-markers";
import { openSlackOutbound } from "./slack-outbound";
import { botReactions, removeEyes } from "./slack-reactions";

// Delivered text arrives with its links rewritten; the transport posts it as is. A dashboard path left in
// the text, such as one quoted in a code block that an earlier part opened, keeps its text.
const ticketUri = "pst://extension-resource/ticket/PS-7?extensionId=pstdio.planner&projectId=planner";
const reply = `Hello from Prompt Studio, see [PS-7](/projects/planner/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticketUri)})`;
const codeTail = `${reply}\n\`\`\``;

const gatewayClient = (target: { teamId: string; generation: number }, transport: DeliveryTransport) => {
  const address = { teamId: target.teamId, generation: target.generation };
  const readChild = gatewayInput();
  const readHost = gatewayStream();
  const receive = (value: unknown) => {
    client.receive(value);
    reactions.receive(value);
  };
  const permissions = gatewayWritePermissions(address, (frame) => {
    for (const value of readHost(frame)) receive(value);
  });
  const write = async (frame: Uint8Array) => {
    for (const value of readChild(frame)) {
      if (!permissions.receive(value)) {
        receive(await serveGatewayPost(address, transport, value, permissions.check));
      }
    }
  };
  const client = gatewayRequests(address, write);
  const reactions = gatewayRequests(address, write);
  return { client, reactions, permissions, address };
};

test("a concurrent reaction cannot consume either upload permission", async () => {
  const target = { teamId: "T123", channelId: "C123", generation: 1, threadTs: "1710000000.000001" };
  const files = [{ name: "shot.png", data: Buffer.alloc(90000, 42).toString("base64") }];
  const { client, reactions } = gatewayClient(target, {
    async post(request) {
      if ((await request.authorize?.()) !== true || (await request.authorize?.()) !== true)
        return { kind: "accessDenied" };
      return { kind: "delivered", messageId: "F123" };
    },
    async reaction({ authorize, messageTs }) {
      return (await authorize()) === true ? { kind: "delivered", messageId: messageTs } : { kind: "accessDenied" };
    },
  });
  let checks = 0;
  let reactionResult: PostResult | undefined;
  const result = await client.post({
    target,
    text: "Screenshot",
    files,
    authorize: async () => {
      if (++checks === 2)
        reactionResult = await reactions.reaction!({
          target,
          action: "add",
          emoji: "eyes",
          messageTs: target.threadTs,
          authorize: async () => false,
        });
      return true;
    },
  });
  expect(reactionResult).toEqual({ kind: "accessDenied" });
  expect(checks).toBe(2);
  expect(result).toEqual({ kind: "delivered", messageId: "F123" });
});

test("the verified Slack connection shares sender lookups and tolerates missing profiles", async () => {
  const calls: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname === "/api/auth.test")
        return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      const id = String((await request.formData()).get("user"));
      calls.push(id);
      if (id === "U404") return Response.json({ ok: false, error: "user_not_found" });
      return Response.json({ ok: true, user: { id, profile: { display_name: "  Aurélien\n\u202e Franky " } } });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-sender-"));
  try {
    const transport = await openSlackOutbound({
      token: "xoxb-fake-for-loopback-only",
      teamId: "T123",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      const lookup = transport.senderName;
      expect(await Promise.all([lookup("U456"), lookup("U456")])).toEqual(["Aurélien Franky", "Aurélien Franky"]);
      expect(await lookup("U456")).toBe("Aurélien Franky");
      expect(await lookup("U404")).toBeUndefined();
      expect(await lookup("U404")).toBeUndefined();
      expect(calls).toEqual(["U456", "U404"]);
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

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
      expect(fields.get("markdown_text")).toBe(reply);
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
          text: reply,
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
      expect(await transport.stream!({ target, action: { kind: "append", messageId, text: codeTail } })).toEqual({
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
        // Stream text arrives rewritten; a code block continued from the first append keeps its text.
        ["/api/chat.appendStream", { channel: target.channelId, ts: messageId, markdown_text: codeTail }],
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

      const { client, permissions, address } = gatewayClient(target, transport);
      let permitted = true;
      const authorize = async () => permitted;
      onAudienceLookup = () => {
        permitted = false;
      };
      writeError = undefined;
      const beforeRevocation = calls.length;
      const sourceTarget = { ...address, channelId: target.channelId };
      expect(await client.post({ target: sourceTarget, text: "source alert", authorize })).toEqual({
        kind: "accessDenied",
      });
      permitted = true;
      expect(await client.post({ target, text: "final or multipart reply", authorize })).toEqual({
        kind: "accessDenied",
      });
      permitted = true;
      expect(await client.stream!({ target, action: start, authorize })).toEqual({ kind: "accessDenied" });
      const independent = { target: sourceTarget, text: "direct update", independent: true, authorize };
      expect(await client.post(independent)).toEqual({ kind: "accessDenied" });
      expect(calls).toHaveLength(beforeRevocation);
      // A write-only installation cannot look up the audience. A lookup here would revoke permission.
      permitted = true;
      expect(await client.post(independent)).toEqual({ kind: "delivered", messageId });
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
      expect(await transport.post({ target: sourceTarget, text: "source alert", authorize })).toEqual({
        kind: "rejected",
      });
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
  let lookups = 0;
  const downloads: { path: string; authorization: string | null }[] = [];
  const files: Record<string, Record<string, unknown>> = {};
  const fileInfo = (id: string) => {
    if (id === "F996") return new Response(null, { status: 408 });
    if (id === "F997") return Response.json({ ok: false, error: "service_unavailable" });
    if (id === "F998") return Response.json({ ok: false, error: "missing_scope", detail: "private" });
    return files[id]
      ? Response.json({ ok: true, file: files[id] })
      : Response.json({ ok: false, error: "file_not_found" });
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (url.pathname === "/api/files.info") {
        lookups++;
        const id = String((await request.formData()).get("file"));
        return fileInfo(id);
      }
      downloads.push({ path: url.pathname, authorization: request.headers.get("authorization") });
      if (url.pathname === "/redirect") return Response.redirect(new URL("/download", request.url).href, 302);
      if (url.pathname === "/sign-in")
        return new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } });
      if (url.pathname === "/timeout") return new Response(null, { status: 408 });
      if (url.pathname === "/busy") return new Response(null, { status: 503 });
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
  hosted("F109", "/timeout");
  hosted("F108", "/busy", { name: "image-1.png", mimetype: "image/png" });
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
    expect(await read("F998")).toEqual({ kind: "unavailable", reason: "missing_scope" });
    expect(await read("F100")).toEqual({ kind: "file", name: "report.pdf", mimeType: "application/pdf", size: 70_000 });
    expect(downloads).toEqual([]);
    const { client, permissions } = gatewayClient(target, transport);
    const before = lookups;
    const denied = await client.slackFile?.({
      target: { ...target, threadTs: "1710000000.000001" },
      fileId: "F100",
      maxBytes: body.length,
      authorize: async () => lookups === before,
    });
    expect(lookups).toBe(before + 1);
    expect(denied).toEqual({ kind: "retry" });
    expect(downloads).toEqual([]);
    const downloaded = await read("F100", body.length);
    expect(downloaded?.kind === "file" && Buffer.from(downloaded.data ?? []).equals(Buffer.from(body))).toBe(true);
    expect(downloads).toEqual([{ path: "/download", authorization: `Bearer ${token}` }]);
    expect(await read("F100", body.length - 1)).toEqual({ kind: "unavailable" });
    for (const id of ["F101", "F102", "F104", "F105", "F106", "F107", "F999"]) {
      expect({ id, result: await read(id, body.length) }).toEqual({ id, result: { kind: "unavailable" } });
    }
    expect(await transport.slackFile?.({ target: { ...target, teamId: "T999" }, fileId: "F100" })).toEqual({
      kind: "unavailable",
    });
    expect(await client.slackFile?.({ target, fileId: "F996" })).toEqual({ kind: "retry" });
    expect(await client.slackFile?.({ target, fileId: "F109", maxBytes: body.length })).toEqual({ kind: "retry" });
    permissions.close();
    expect(await read("F996")).toEqual({ kind: "retry" });
    expect(await read("F997")).toEqual({ kind: "retry" });
    expect(await read("F108", body.length)).toEqual({ kind: "retry" });
    expect(await read("F103", body.length)).toEqual({ kind: "retry" });
    // The redirect target was never requested, and the token never left the Slack file origin.
    expect(downloads.map(({ path }) => path)).toEqual([
      "/download",
      "/redirect",
      "/sign-in",
      "/download",
      "/timeout",
      "/busy",
      "/slow",
    ]);
  } finally {
    await transport.close();
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
}, 15_000);

test.each([
  "successful",
  "missing_scope",
])("gateway orders eyes (%s) on the original message without blocking receipts or exposing Slack errors", async (addError) => {
  const calls: string[] = [];
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let audience = { is_ext_shared: true, is_pending_ext_shared: false };
  const warnings: string[] = [];
  const warned = Promise.withResolvers<string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", ...audience } });
      if (method === "/api/chat.startStream") return Response.json({ ok: true, ts: "1710000002.000003" });
      const fields = await request.formData();
      calls.push([method, fields.get("channel"), fields.get("timestamp"), fields.get("name")].join(" "));
      if (method === "/api/reactions.add") {
        started.resolve();
        await release.promise;
        return Response.json(addError === "successful" ? { ok: true } : { ok: false, error: addError });
      }

      return Response.json({ ok: false, error: "missing_scope", detail: "private" });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-reaction-"));
  const address = { teamId: "T123", generation: 1 };

  try {
    const transport = await openSlackOutbound({
      teamId: address.teamId,
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      const audienceTarget = { ...address, channelId: "C123", botUserId: "U123" };
      expect(await transport.audience!(audienceTarget)).toBe(false);
      audience = { is_ext_shared: false, is_pending_ext_shared: true };
      expect(await transport.audience!(audienceTarget)).toBe(false);
      expect(calls).toEqual([]);
      audience.is_pending_ext_shared = false;
      const receive = receiveReactions(address, transport.botUserId, transport.react, (frame) => {
        for (const value of gatewayStream()(frame)) {
          const warning = reactionWarning(address, value);
          if (!warning) continue;
          warnings.push(warning);
          warned.resolve(warning);
        }
      });
      const send = (action: string, target: object) =>
        receive({ version: 1, ...address, ...target, kind: "eyes", action });
      const message = {
        teamId: "T123",
        botUserId: "U123",
        channelId: "C123",
        threadTs: "1710000000.000001",
        messageTs: "1710000001.000002",
      };
      send("add", { ...message, botUserId: "U456" });
      const ingress = gatewayIngress(address, (frame) => {
        const accepted = readGatewayIngress([...gatewayStream()(frame)][0], address)!;
        send("add", accepted.message);
        ingress.receive({
          ...address,
          version: 1,
          kind: "ingressReceipt",
          correlationId: accepted.correlationId,
          disposition: "persisted",
        });
      });
      const receipt = ingress.ingest({
        ...message,
        appId: "A123",
        eventId: "Ev123",
        senderId: "U456",
        kind: "app_mention",
        text: "hello",
      });
      await started.promise;
      expect(await receipt).toBe("persisted");
      expect(
        await transport.stream!({
          target: { ...address, ...message },
          action: { kind: "start", recipientId: "U456", text: "first" },
        }),
      ).toEqual({ kind: "delivered", messageId: "1710000002.000003" });
      send("remove", message);
      expect(calls).toEqual(["/api/reactions.add C123 1710000001.000002 eyes"]);
      release.resolve();

      const denied = addError === "missing_scope";
      const warning = denied ? "Slack reactions.add failed." : "Slack reactions.remove failed.";
      expect(await warned.promise).toBe(warning);
      expect(warnings).toEqual([warning]);
      expect(calls).toEqual([
        "/api/reactions.add C123 1710000001.000002 eyes",
        ...(denied ? [] : ["/api/reactions.remove C123 1710000001.000002 eyes"]),
      ]);
      if (!denied) {
        await expect(transport.react("remove", message.channelId, message.messageTs)).rejects.toThrow();
        expect(calls).toHaveLength(3);
      }
    } finally {
      await transport.close();
    }
  } finally {
    release.resolve();
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("reaction writes use none of the audience budget needed for admission and replies", async () => {
  const calls: string[] = [];
  let lookups = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      calls.push(method);
      if (method === "/api/conversations.info") {
        if (++lookups > 3) return new Response("", { status: 429, headers: { "retry-after": "30" } });
        const id = (await request.formData()).get("channel");
        return Response.json({ ok: true, channel: { id, is_ext_shared: false } });
      }
      return Response.json({ ok: true });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-reaction-"));
  const address = { teamId: "T123", generation: 1 };
  const message = { ...address, channelId: "C123", messageTs: "1710000001.000002", botUserId: "U123" };
  try {
    const transport = await openSlackOutbound({
      ...address,
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      await Promise.all(
        ["C123", "C456", "C123"].map((channel, index) => transport.react("add", channel, `1710000001.00000${index}`)),
      );
      expect(await transport.audience!(message)).toBe(true);
      expect(calls.filter((method) => method === "/api/reactions.add")).toHaveLength(3);
      expect(await transport.audience!(message)).toBe(true);
      expect(await transport.audience!(message)).toBe(true);
      expect(lookups).toBe(3);
      expect(await transport.audience!(message)).toBe("pending");
      await transport.react("add", "C456", message.messageTs);
      expect(lookups).toBe(4);
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test.each([
  "present",
  "deleted",
])("only owned reactions are cleared after a gateway restart (%s message)", async (message) => {
  const calls: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: false } });
      const ts = (await request.formData()).get("timestamp");
      calls.push([method, ts].join(" "));
      if (method === "/api/reactions.remove" && message === "deleted")
        return Response.json({ ok: false, error: "message_not_found" });
      if (method === "/api/reactions.add" && ts === "1710000001.000003")
        return Response.json({ ok: false, error: "already_reacted" });
      return Response.json({ ok: true });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-restart-"));
  const open = () =>
    openSlackOutbound({
      teamId: "T123",
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
  try {
    const first = await open();
    try {
      await first.react("add", "C123", "1710000001.000002");
      await first.react("add", "C123", "1710000001.000003");
    } finally {
      await first.close();
    }
    // Both a lost acknowledgement and a crash before the call leave intent on disk.
    const markers = reactionMarkers(stateRoot, "T123", "U123");
    expect(await markers.remember("C123", "1710000001.000003")).toBeTrue();
    await markers.remember("C123", "1710000001.000004");
    const second = await open();
    try {
      await second.react("add", "C123", "1710000001.000003");
      await second.react("add", "C123", "1710000001.000004");
      await second.react("remove", "C123", "1710000001.000003");
      await second.react("remove", "C123", "1710000001.000004");
      await second.react("remove", "C123", "1710000001.000002");
      await second.react("remove", "C123", "1710000001.000002");
    } finally {
      await second.close();
    }
    expect(calls).toEqual([
      "/api/reactions.add 1710000001.000002",
      "/api/reactions.add 1710000001.000003",
      "/api/reactions.add 1710000001.000003",
      "/api/reactions.add 1710000001.000004",
      "/api/reactions.remove 1710000001.000003",
      "/api/reactions.remove 1710000001.000004",
      "/api/reactions.remove 1710000001.000002",
    ]);
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

// The transient retry and two absence checks wait 1 s, 1 s and 2 s before the final removal.
test("a lost add response survives restart, transient removal failure and a late Slack write", async () => {
  let visible = false;
  const calls: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: false } });
      calls.push(method);
      if (calls.length <= 2) return new Response("Lost response", { status: 502 });
      if (calls.length === 3 || calls.length === 4) {
        // Slack commits the original write just after the second absence.
        if (calls.length === 4) visible = true;
        return Response.json({ ok: false, error: "no_reaction" });
      }
      if (!visible) return Response.json({ ok: false, error: "no_reaction" });
      visible = false;
      return Response.json({ ok: true });
    },
  });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-lost-"));
  const open = () =>
    openSlackOutbound({
      teamId: "T123",
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
  try {
    const first = await open();
    try {
      await expect(first.react("add", "C123", "1710000001.000002")).rejects.toThrow();
    } finally {
      await first.close();
    }
    const second = await open();
    try {
      await second.react("remove", "C123", "1710000001.000002");
    } finally {
      await second.close();
    }
    expect(calls).toEqual([
      "/api/reactions.add",
      "/api/reactions.remove",
      "/api/reactions.remove",
      "/api/reactions.remove",
      "/api/reactions.remove",
    ]);
    expect(visible).toBe(false);
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
}, 15_000);

test("terminal cleanup respects a long rate limit and survives repeated errors", async () => {
  let attempts = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      attempts++;
      if (attempts === 1) return new Response("", { status: 429, headers: { "retry-after": "90" } });
      if (attempts < 4) return new Response("", { status: 502 });
      return Response.json({ ok: true });
    },
  });
  try {
    const client = new WebClient("xoxb-fake-for-loopback-only", {
      slackApiUrl: new URL("api/", server.url).href,
      rejectRateLimitedCalls: true,
      retryConfig: { retries: 0 },
    });
    const delays: number[] = [];
    let warnings = 0;
    await removeEyes(
      client,
      { channel: "C123", timestamp: "1710000001.000002", name: "eyes" },
      async (ms) => {
        delays.push(ms);
      },
      async () => true,
      () => {
        warnings++;
      },
    );
    expect(warnings).toBe(1);
    expect(delays).toEqual([90000, 2000, 4000]);
    expect(attempts).toBe(4);
  } finally {
    await server.stop(true);
  }
});

test("cleanup retries an unreadable marker without removing unowned reactions", async () => {
  const root = mkdtempSync(join(tmpdir(), "channels-marker-"));
  try {
    const args = { channel: "C123", timestamp: "1710000001.000002", name: "eyes" };
    const markers = reactionMarkers(root, "T123", "U123");
    // A NUL makes lstat reject on every platform. Windows can treat an overlong path as a missing marker.
    const inaccessible = reactionMarkers(join(root, "invalid\0path"), "T123", "U123");
    let retries = 0;
    let warnings = 0;
    const client = new WebClient("fake", { slackApiUrl: "http://127.0.0.1:1/", retryConfig: { retries: 0 } });
    await removeEyes(
      client,
      args,
      async () => {
        if (++retries > 1) throw new Error("unexpected retry");
      },
      () => (retries ? markers : inaccessible).owns(args.channel, args.timestamp),
      () => {
        warnings++;
      },
    );
    expect(retries).toBe(1);
    expect(warnings).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("failed status marker storage still permits cleanup in the current gateway", async () => {
  const root = mkdtempSync(join(tmpdir(), "channels-volatile-"));
  try {
    const markers = reactionMarkers(join(root, "missing"), "T123", "U123", "status");
    let warned = false;
    const target = ["C123", "1710000001.000002"] as const;
    await markers.remember(...target, () => {
      warned = true;
    });
    expect(warned).toBe(true);
    expect(await markers.owns(...target)).toBe(true);
    await markers.forget(...target);
    expect(await markers.owns(...target)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restart retries an unavailable marker directory", async () => {
  const root = mkdtempSync(join(tmpdir(), "channels-scan-"));
  const directory = join(root, "gateway");
  const markers = reactionMarkers(directory, "T123", "U123");
  const controller = new AbortController();
  const recovered: string[] = [];
  let warnings = 0;
  try {
    const ready = Promise.withResolvers<void>();
    const scan = retryCleanup(
      () => markers.recover((channel, ts) => recovered.push(channel, ts)),
      controller.signal,
      () => {
        warnings++;
        ready.resolve();
      },
    );
    await ready.promise;
    mkdirSync(directory);
    await markers.remember("C123", "1710000001.000002");
    await scan;
    expect(warnings).toBe(1);
    expect(recovered).toEqual(["C123", "1710000001.000002"]);
  } finally {
    controller.abort();
    rmSync(root, { recursive: true, force: true });
  }
});

test("upgrading twice transfers only the verified bot's cleanup markers", async () => {
  const root = mkdtempSync(join(tmpdir(), "channels-upgrade-"));
  try {
    const old = join(root, "pstdio.channels", "gateway");
    const next = join(root, "pstdio.channel-slack", "gateway");
    for (const path of [old, next]) mkdirSync(path, { recursive: true });
    const target = ["C123", "1710000001.000002"] as const;
    await reactionMarkers(old, "T123", "U456").remember(...target);
    for (const kind of ["eyes", "status"] as const)
      await reactionMarkers(old, "T123", "U123", kind).remember(...target);
    for (let i = 0; i < 2; i++) await migrateMarkers(next, "T123", "U123");
    for (const kind of ["eyes", "status"] as const) {
      expect(await reactionMarkers(old, "T123", "U123", kind).owns(...target)).toBe(false);
      expect(await reactionMarkers(next, "T123", "U123", kind).owns(...target)).toBe(true);
    }
    expect(await reactionMarkers(old, "T123", "U456").owns(...target)).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.each([
  ["internal_error", "offline"],
  ["invalid_auth", "credential_unavailable"],
])("gateway authentication classifies %s after discovery", async (error, code) => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ ok: false, error }) });
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-auth-"));
  try {
    await expect(
      openSlackOutbound({
        token: "xoxb-fake-for-loopback-only",
        teamId: "T123",
        stateRoot,
        apiUrl: new URL("api/", server.url).href,
      }),
    ).rejects.toMatchObject({ code });
  } finally {
    server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("shares the answer and screenshot together, rechecking permission before completion", async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-upload-"));
  const target = { teamId: "T123", botUserId: "U123", channelId: "C123", threadTs: "1710000000.000001", generation: 1 };
  const data = Buffer.alloc(90000, 42);
  const calls: string[] = [];
  let mode = "ok";
  let shared: FormData | undefined;
  const complete = async (req: Request) => {
    shared = await req.formData();
    if (
      ["blocked_file_type", "invalid_blocks", "posting_to_channel_denied", "slack_connect_blocked_file_type"].includes(
        mode,
      )
    )
      return Response.json({ ok: false, error: mode });
    if (mode === "delayed-pair" || mode === "conflicting-pair")
      return Response.json({ ok: true, files: [{ id: "F123" }, { id: "F456" }] });
    if (mode === "partial" || mode === "conflict" || mode === "same") {
      const share = (ts: string) => ({ public: { C123: [{ ts, thread_ts: target.threadTs }] } });
      const shares = share("1710000002.000003");
      const first = mode === "same" ? shares : share("1710000004.000005");
      return Response.json({
        ok: true,
        files: [
          { id: "F123", shares: mode === "partial" ? undefined : first },
          { id: "F456", shares },
        ],
      });
    }
    return Response.json({ ok: true, files: mode === "lost" ? [] : [{ id: "F123" }] });
  };
  const lookups: string[] = [];
  const pairInfo = (id: string) => {
    lookups.push(id);
    if (mode === "delayed-pair" && (lookups.length <= 2 || id === "F123"))
      return Response.json({ ok: true, file: { id } });
    const ts = id === "F123" ? "1710000004.000005" : "1710000002.000003";
    return Response.json({
      ok: true,
      file: { id, shares: { private: { C123: [{ ts, thread_ts: target.threadTs }] } } },
    });
  };
  const info = (id: string) => {
    if (mode === "delayed-pair" || mode === "conflicting-pair") return pairInfo(id);
    if (mode === "delayed") {
      mode = "thread";
      return Response.json({ ok: true, file: { id: "F123", shares: {} } });
    }
    if (mode === "thread" || mode === "other") {
      const thread_ts = mode === "thread" ? target.threadTs : "1710000003.000004";
      return Response.json({
        ok: true,
        file: { id: "F123", shares: { private: { C123: [{ ts: "1710000002.000003", thread_ts }] } } },
      });
    }
    if (mode === "limited_info") {
      mode = "ok";
      return new Response(null, { status: 429, headers: { "retry-after": "1" } });
    }
    if (mode === "no_metadata") return Response.json({ ok: false, error: "missing_scope" });
    const attempts = calls.filter((path) => path === "/api/files.info").length;
    if (attempts === 1) return Response.json({ ok: false, error: "internal_error" });
    if (attempts === 2) return Response.json({ ok: true, file: { id: "F123" } });
    return Response.json({
      ok: true,
      file: { id: "F123", shares: { private: { C123: [{ ts: "1710000001.000002" }] } } },
    });
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      calls.push(path);
      if (path === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (path === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: false } });
      if (path === "/api/files.getUploadURLExternal") {
        if (["missing_scope", "file_uploads_disabled", "file_upload_size_restricted", "internal_error"].includes(mode))
          return Response.json({ ok: false, error: mode });
        const fields = await req.formData();
        const filename = String(fields.get("filename"));
        const ids = new Map([
          ["shot.png", "F123"],
          ["other.png", "F456"],
        ]);
        expect(ids.has(filename)).toBe(true);
        expect(fields.get("length")).toBe(String(data.length));
        return Response.json({
          ok: true,
          file_id: ids.get(filename),
          upload_url: new URL("/upload", req.url).href,
        });
      }
      if (path === "/upload") {
        expect(req.headers.has("authorization")).toBe(false);
        expect(Buffer.from(await req.arrayBuffer()).equals(data)).toBe(true);
        if (mode === "slow") return new Response(null, { status: 429, headers: { "retry-after": "3" } });
        return new Response("OK");
      }
      if (path === "/api/files.info") return info(String((await req.formData()).get("file")));
      if (path === "/api/files.completeUploadExternal") return complete(req);
      return new Response(null, { status: 400 });
    },
  });
  const transport = await openSlackOutbound({
    stateRoot,
    teamId: "T123",
    token: "xoxb-fake",
    apiUrl: new URL("api/", server.url).href,
    files: { origin: server.url.origin, timeoutMs: 5000 },
  });
  try {
    const { client } = gatewayClient(target, transport);
    const post = () =>
      client.post({
        target,
        text: "See [report](https://example.com)",
        files: [{ name: "shot.png", data: data.toString("base64") }],
        authorize: async () => mode !== "deny" || !calls.includes("/upload"),
      });
    expect(await post()).toEqual({ kind: "delivered", messageId: "F123" });
    expect(shared?.get("thread_ts")).toBe(target.threadTs);
    expect(shared?.get("channel_id")).toBe(target.channelId);
    expect(JSON.parse(String(shared?.get("blocks")))).toEqual([
      { type: "markdown", text: "See [report](https://example.com)" },
    ]);
    expect(shared?.get("files")).toContain("F123");
    expect(calls).not.toContain("/api/chat.postMessage");
    const rootPost = () =>
      client.post({
        target: { ...target, threadTs: undefined },
        text: "Root",
        files: [{ name: "shot.png", data: data.toString("base64") }],
        authorize: async () => true,
      });
    expect(await rootPost()).toEqual({ kind: "delivered", messageId: "1710000001.000002" });
    expect(shared?.get("thread_ts")).toBeNull();
    expect(calls.filter((path) => path === "/api/files.completeUploadExternal")).toHaveLength(2);
    mode = "limited_info";
    const started = performance.now();
    expect(await rootPost()).toEqual({ kind: "delivered", messageId: "1710000001.000002" });
    expect(performance.now() - started).toBeGreaterThanOrEqual(990);
    mode = "no_metadata";
    expect(await rootPost()).toEqual({ kind: "uncertain" });
    expect(await post()).toEqual({ kind: "delivered", messageId: "F123" });
    mode = "other";
    expect(await post()).toEqual({ kind: "delivered", messageId: "F123" });
    mode = "delayed";
    calls.length = 0;
    const mapped = { kind: "delivered", messageId: "F123", uploadTs: "1710000002.000003" } as const;
    expect(await post()).toEqual(mapped);
    expect(calls.filter((path) => path === "/api/files.info")).toHaveLength(2);
    expect(calls.filter((path) => path === "/api/files.completeUploadExternal")).toHaveLength(1);
    calls.length = 0;
    const pair = () =>
      client.post({
        target,
        text: "Two screenshots",
        files: ["shot.png", "other.png"].map((name) => ({ name, data: data.toString("base64") })),
        authorize: async () => true,
      });
    mode = "partial";
    expect(await pair()).toEqual(mapped);
    mode = "same";
    expect(await pair()).toEqual(mapped);
    mode = "conflict";
    expect(await pair()).toEqual({ kind: "delivered", messageId: "F123" });
    expect(calls).not.toContain("/api/files.info");
    calls.length = 0;
    mode = "delayed-pair";
    expect(await pair()).toEqual(mapped);
    expect(lookups).toEqual(["F123", "F456", "F123", "F456"]);
    expect(calls.filter((path) => path === "/api/files.completeUploadExternal")).toHaveLength(1);
    expect(calls.filter((path) => path === "/upload")).toHaveLength(2);
    mode = "conflicting-pair";
    expect(await pair()).toEqual({ kind: "delivered", messageId: "F123" });
    mode = "lost";
    expect(await post()).toEqual({ kind: "uncertain" });
    mode = "slow";
    expect(await post()).toEqual({ kind: "rateLimited", retryAfterMs: 3000 });
    for (mode of [
      "missing_scope",
      "file_uploads_disabled",
      "file_upload_size_restricted",
      "blocked_file_type",
      "invalid_blocks",
      "posting_to_channel_denied",
      "slack_connect_blocked_file_type",
    ])
      expect(await post()).toEqual({ kind: "rejected" });
    mode = "internal_error";
    expect(await post()).toEqual({ kind: "rateLimited", retryAfterMs: 0 });
    mode = "deny";
    calls.length = 0;
    expect(await post()).toEqual({ kind: "accessDenied" });
    expect(calls).toContain("/upload");
    expect(calls).not.toContain("/api/files.completeUploadExternal");
  } finally {
    await transport.close();
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
}, 10000);

test("bot reactions check permission, preserve deliberate eyes and report Slack rejections once", async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-agent-reactions-"));
  const target = { teamId: "T123", generation: 1, channelId: "C123", threadTs: "1710000000.000001", botUserId: "U123" };
  const messageTs = "1710000001.000002";
  const calls: string[] = [];
  const markers = reactionMarkers(stateRoot, target.teamId, target.botUserId);
  let recorded = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: false } });
      const fields = await request.formData();
      const name = fields.get("name");
      calls.push([method, fields.get("channel"), fields.get("timestamp"), name].join(" "));
      if (name === "eyes") {
        if (calls.length === 1) recorded = await markers.owns("C123", messageTs);
        else return Response.json({ ok: false, error: "already_reacted" });
      }
      if (name === "unknown") return Response.json({ ok: false, error: "invalid_name" });
      return Response.json({ ok: true });
    },
  });
  try {
    const transport = await openSlackOutbound({
      teamId: "T123",
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
    try {
      const { client } = gatewayClient(target, transport);
      const react = (emoji: string, action: "add" | "remove" = "add", allowed = true) =>
        client.reaction!({ target, messageTs, emoji, action, authorize: async () => allowed });
      await transport.react("add", "C123", messageTs);
      expect(recorded).toBeTrue();
      expect(await react("white_check_mark", "add", false)).toEqual({ kind: "accessDenied" });
      const results = await Promise.all([
        react("white_check_mark"),
        client.reaction!({
          target: { ...target, threadTs: "1710000002.000003" },
          messageTs: "1710000002.000003",
          emoji: "x",
          action: "remove",
          authorize: async () => true,
        }),
      ]);
      expect(results).toEqual([
        { kind: "delivered", messageId: messageTs },
        { kind: "delivered", messageId: "1710000002.000003" },
      ]);
      expect(await react("unknown")).toEqual({ kind: "rejected" });
      expect(await react("eyes")).toMatchObject({ kind: "delivered" });
      await transport.react("remove", "C123", messageTs);
      expect(calls).toEqual([
        `/api/reactions.add C123 ${messageTs} eyes`,
        `/api/reactions.add C123 ${messageTs} white_check_mark`,
        "/api/reactions.remove C123 1710000002.000003 x",
        `/api/reactions.add C123 ${messageTs} unknown`,
        `/api/reactions.add C123 ${messageTs} eyes`,
      ]);
    } finally {
      await transport.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("deliberate eyes survive a restart and supersede rate-limited cleanup without holding replies", async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), "channels-chosen-"));
  const target = { teamId: "T123", generation: 1, channelId: "C123", threadTs: "1710000000.000001", botUserId: "U123" };
  const messageTs = "1710000001.000002";
  const calls: string[] = [];
  const limited = Promise.withResolvers<void>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, team_id: "T123", user_id: "U123" });
      if (method === "/api/conversations.info")
        return Response.json({ ok: true, channel: { id: "C123", is_ext_shared: false } });
      calls.push(method);
      if (method === "/api/reactions.remove")
        return new Response("", { status: 429, headers: { "retry-after": "30" } });
      if (method === "/api/chat.postMessage")
        return Response.json({ ok: true, channel: "C123", ts: "1710000002.000003", message: { text: "Done" } });
      if (calls.length > 1) return Response.json({ ok: false, error: "already_reacted" });
      return Response.json({ ok: true });
    },
  });
  const open = () =>
    openSlackOutbound({
      teamId: "T123",
      token: "xoxb-fake-for-loopback-only",
      apiUrl: new URL("api/", server.url).href,
      stateRoot,
    });
  try {
    const first = await open();
    try {
      await first.react("add", "C123", messageTs);
      const cleanup = first.react("remove", "C123", messageTs, () => limited.resolve()).catch(() => undefined);
      await limited.promise;
      const { client } = gatewayClient(target, first);
      const [reaction, reply] = await Promise.all([
        client.reaction!({ target, messageTs, emoji: "eyes", action: "add", authorize: async () => true }),
        first.post({ target, text: "Done", authorize: async () => true }),
      ]);
      expect(reaction.kind).toBe("delivered");
      expect(reply.kind).toBe("delivered");
      await first.close();
      await cleanup;
    } catch (error) {
      await first.close();
      throw error;
    }
    const next = await open();
    try {
      const count = calls.length;
      await next.react("add", "C123", messageTs);
      await next.react("remove", "C123", messageTs);
      expect(calls).toHaveLength(count);
    } finally {
      await next.close();
    }
  } finally {
    await server.stop(true);
    rmSync(stateRoot, { recursive: true, force: true });
  }
});

test("working eyes retry after Slack's delay only while the request is active", async () => {
  const root = mkdtempSync(join(tmpdir(), "channels-limit-"));
  const controller = new AbortController();
  const calls: string[] = [];
  const retried = Promise.withResolvers<void>();
  const client = {
    reactions: {
      async add({ timestamp }: { timestamp: string }) {
        calls.push(timestamp);
        if (calls.length <= 2) throw { code: "RATE_LIMITED", retryAfter: 1 };
        retried.resolve();
      },
    },
  } as unknown as WebClient;
  const transport = botReactions(client, root, "T123", "U123", controller.signal, async () => undefined);
  try {
    const ended = "1710000001.000001";
    const active = "1710000001.000002";
    await transport.react("add", "C123", ended);
    await transport.react("remove", "C123", ended);
    await transport.react("add", "C123", active);
    await retried.promise;
    expect(calls).toEqual([ended, active, active]);
  } finally {
    controller.abort();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the child orders reactions after the parent stops waiting for an add receipt", async () => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const calls: string[] = [];
  const client = {
    reactions: {
      async add() {
        started.resolve();
        await finish.promise;
        calls.push("add");
      },
      async remove({ timestamp }: { timestamp: string }) {
        calls.push(timestamp);
      },
    },
  } as unknown as WebClient;
  const transport = botReactions(client, "", "T123", "U123", new AbortController().signal, async () => undefined);
  const target = { teamId: "T123", generation: 1, channelId: "C123", threadTs: "1710000000.000001", botUserId: "U123" };
  const react = (action: "add" | "remove", messageTs = target.threadTs) =>
    transport.reaction({ target, messageTs, emoji: "white_check_mark", action, authorize: async () => true });
  const add = react("add");
  await started.promise;
  const remove = react("remove");
  await react("remove", "1710000001.000002");
  finish.resolve();
  await Promise.all([add, remove]);
  expect(calls).toEqual(["1710000001.000002", "add", target.threadTs]);
});

test.each([
  "normal",
  "restart",
  "superseded",
  "older reservation",
])("explicit eyes removal reconciles a late temporary add (%s)", async (scenario) => {
  const supersede = scenario === "superseded";
  const lostAdds = scenario === "older reservation" ? 2 : 1;
  const root = mkdtempSync(join(tmpdir(), "channels-late-"));
  const controller = new AbortController();
  const target = { teamId: "T123", generation: 1, channelId: "C123", threadTs: "1710000000.000001", botUserId: "U123" };
  const messageTs = target.threadTs;
  const absent = Promise.withResolvers<void>();
  let visible = false;
  let adds = 0;
  const client = {
    reactions: {
      async add() {
        if (++adds <= lostAdds) throw new Error("Lost response");
        visible = true;
      },
      async remove() {
        if (!visible) {
          visible = true;
          absent.resolve();
          throw { data: { error: "no_reaction" } };
        }
        visible = false;
      },
    },
  } as unknown as WebClient;
  const transport = botReactions(client, root, "T123", "U123", controller.signal, async () => undefined);
  const react = (action: "add" | "remove") =>
    transport.reaction({ target, messageTs, emoji: "eyes", action, protect: true, authorize: async () => true });
  try {
    await expect(transport.react("add", "C123", messageTs)).rejects.toThrow("Lost response");
    if (lostAdds === 2) expect((await react("add")).kind).toBe("uncertain");
    const removal = react("remove");
    await absent.promise;
    if (supersede) expect((await react("add")).kind).toBe("delivered");
    let active = transport;
    if (scenario === "restart") {
      controller.abort();
      await expect(removal).rejects.toThrow();
      active = botReactions(client, root, "T123", "U123", new AbortController().signal, async () => undefined);
    } else {
      const result = await removal;
      expect(result.kind).toBe(supersede ? "uncertain" : "delivered");
      expect(visible).toBe(supersede);
    }
    await active.react("add", "C123", messageTs);
    await active.react("remove", "C123", messageTs);
    expect(adds).toBe(supersede ? 2 : lostAdds);
    expect(visible).toBe(supersede);
  } finally {
    controller.abort();
    rmSync(root, { recursive: true, force: true });
  }
});

test.each(["reserve", "rollback"])("a storage failure preserves the eyes rejection (%s)", async (failure) => {
  const root = mkdtempSync(join(tmpdir(), "channels-override-"));
  const target = { teamId: "T123", generation: 1, channelId: "C123", threadTs: "1710000000.000001", botUserId: "U123" };
  let adds = 0;
  let reservation = "";
  const client = {
    reactions: {
      async add() {
        adds++;
        if (adds > 1) return;
        // A non-directory parent can look like a missing marker on Windows.
        const markers = join(root, "markers");
        const [name] = readdirSync(markers);
        reservation = join(markers, name);
        renameSync(reservation, join(root, "saved"));
        mkdirSync(reservation);
        throw { data: { error: "invalid_name" } };
      },
    },
  } as unknown as WebClient;
  if (failure === "rollback") mkdirSync(join(root, "markers"));
  const transport = botReactions(
    client,
    join(root, "markers"),
    "T123",
    "U123",
    new AbortController().signal,
    async () => undefined,
  );
  try {
    const result = await transport.reaction({
      target,
      messageTs: target.threadTs,
      emoji: "eyes",
      action: "add",
      protect: true,
      authorize: async () => true,
    });
    expect(result.kind).toBe("rejected");
    expect(adds).toBe(failure === "reserve" ? 0 : 1);
    if (failure === "rollback") {
      rmSync(reservation, { recursive: true });
      renameSync(join(root, "saved"), reservation);
      await transport.react("add", "C123", target.threadTs);
      expect(adds).toBe(2);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
