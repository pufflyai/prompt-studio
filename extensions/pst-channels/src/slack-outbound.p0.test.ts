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
