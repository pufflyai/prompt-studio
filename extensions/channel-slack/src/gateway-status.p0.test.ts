import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gatewayStream } from "./gateway-protocol";
import { gatewayReactions, receiveReactions, recoverWorkingReaction } from "./gateway-reactions";
import { gatewayStatus, receiveStatus } from "./gateway-status";

import { reactionMarkers } from "./reaction-markers";
import { openSlackOutbound } from "./slack-outbound";

const address = { teamId: "T123", generation: 1 };
const threadTs = "1710000000.000001";
const event = {
  ...address,
  schema: 1,
  appId: "A123",
  eventId: "Ev1",
  id: "one",
  senderId: "U123",
  conversationId: "thread",
  status: "submitted",
  createdAt: 1,
  kind: "message",
  botUserId: "U999",
  channelId: "C123",
  messageTs: "1710000001.000002",
  threadTs,
};
const second = { ...event, id: "two", messageTs: "1710000002.000003" };
const frame = {
  ...address,
  version: 1,
  botUserId: event.botUserId,
  channelId: event.channelId,
  threadTs,
  messageTs: event.messageTs,
  kind: "threadStatus",
  working: true,
};
const directory = () => mkdtemp(join(tmpdir(), "channels-status-"));

test("status refreshes, survives another owner's reply and cleans up after a gateway restart", async () => {
  const root = await directory();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const calls: boolean[] = [];
  const controller = new AbortController();
  const restart = new AbortController();
  try {
    const refreshed = Promise.withResolvers<void>();
    const retained = Promise.withResolvers<void>();
    const receive = receiveStatus(
      address,
      "U999",
      markers,
      async (_channel, _ts, working) => {
        calls.push(working);
        if (calls.length === 2) refreshed.resolve();
        if (calls.length === 3) retained.resolve();
      },
      () => {},
      controller.signal,
      { refreshMs: 15 },
    );
    expect(receive({ ...frame, generation: 2 })).toBeFalse();
    receive({ ...frame, botUserId: "U123" });
    receive({ ...frame, threadTs: "bad" });
    receive(frame);
    await refreshed.promise;
    receive({ ...frame, messageTs: second.messageTs });
    receive({ ...frame, working: false });
    await retained.promise;
    controller.abort();
    expect(calls).toEqual([true, true, true]);
    const cleared = Promise.withResolvers<void>();
    const recovered = receiveStatus(
      address,
      "U999",
      reactionMarkers(root, address.teamId, "U999", "status"),
      async (channel, ts, working) => {
        expect([channel, ts, working]).toEqual(["C123", threadTs, false]);
        cleared.resolve();
      },
      () => {},
      restart.signal,
    );
    recovered({ ...address, version: 1, kind: "threadStatus", ready: true });
    await cleared.promise;
  } finally {
    controller.abort();
    restart.abort();
    await rm(root, { recursive: true, force: true });
  }
});

// The first gateway status case timed out after 14.4s on a Windows x64 release runner.
test.each([
  "ok",
  "missing_scope",
  "unknown_method",
  "deprecated_endpoint",
  "access_denied",
  "rate_limited",
])("verified gateway uses thread status with eyes fallback on %s", async (result) => {
  const root = await directory();
  const calls: string[] = [];
  const shown = Promise.withResolvers<void>();
  const cleared = Promise.withResolvers<void>();
  const removed = Promise.withResolvers<void>();
  const statusResponse = (fields: FormData) => {
    expect(fields.get("channel_id")).toBe("C123");
    expect(fields.get("thread_ts")).toBe(threadTs);
    if (fields.get("status") === "") {
      calls.push("clear");
      cleared.resolve();
      if (["unknown_method", "deprecated_endpoint", "access_denied"].includes(result))
        return Response.json({ ok: false, error: result });
      return Response.json({ ok: true });
    }
    calls.push("working");
    if (result === "ok") expect(String(fields.get("status"))).toContain("réfléchit");
    expect(JSON.parse(String(fields.get("loading_messages")))).toEqual([fields.get("status")]);
    if (result === "rate_limited") return new Response("", { status: 429, headers: { "retry-after": "30" } });
    if (result !== "ok") return Response.json({ ok: false, error: result });
    shown.resolve();
    return Response.json({ ok: true });
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const method = new URL(request.url).pathname;
      if (method === "/api/auth.test") return Response.json({ ok: true, user_id: "U999", team_id: "T123" });
      const fields = await request.formData();
      if (method === "/api/conversations.info") {
        expect(fields.get("include_locale")).toBe("true");
        return Response.json({ ok: true, channel: { id: "C123", locale: "fr-CA", is_ext_shared: false } });
      }
      if (method === "/api/assistant.threads.setStatus") return statusResponse(fields);
      if (method.startsWith("/api/reactions.")) {
        expect(fields.get("timestamp")).toBe(event.messageTs);
        calls.push(method);
        const receipt = method.endsWith("add") ? shown : removed;
        receipt.resolve();
      } else if (method === "/api/chat.postMessage")
        return Response.json({ ok: true, channel: "C123", ts: "1710000009.000001", message: { text: "response" } });
      else throw new Error(method);
      return Response.json({ ok: true });
    },
  });
  const controller = new AbortController();
  const transport = await openSlackOutbound({
    stateRoot: root,
    token: "xoxb-fake-for-loopback-only",
    apiUrl: new URL("api/", server.url).href,
    teamId: address.teamId,
  });
  try {
    const reaction = receiveReactions(address, "U999", transport.react, () => {});
    const write = async (data: Uint8Array) => {
      for (const value of gatewayStream()(data)) if (!reaction(value)) receive(value);
    };
    const worker = gatewayStatus(address, write, controller.signal);
    const reactions = gatewayReactions(address, write, controller.signal);
    const receive = receiveStatus(
      address,
      "U999",
      transport.statusMarkers,
      transport.setStatus,
      (data) => {
        for (const value of gatewayStream()(data)) worker.fallback(value, reactions.add);
      },
      controller.signal,
    );
    expect(await transport.statusAudience("C123")).toBeTrue();
    worker.startWorking(event);
    await shown.promise;
    expect((await transport.post({ target: { ...address, channelId: "C123" }, text: "response" })).kind).toBe(
      "delivered",
    );
    worker.stopWorking(event);
    reactions.remove(event);
    if (result !== "rate_limited") await cleared.promise;
    if (result !== "ok") await removed.promise;
    if (["unknown_method", "deprecated_endpoint", "access_denied"].includes(result)) {
      for (let i = 0; i < 100 && (await transport.statusMarkers.owns("C123", threadTs)); i++) await Bun.sleep(2);
      expect(await transport.statusMarkers.owns("C123", threadTs)).toBeFalse();
    }
    expect(calls.slice(0, 2)).toEqual(["working", result === "ok" ? "clear" : "/api/reactions.add"]);
  } finally {
    controller.abort();
    await transport.close();
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("an in-flight clear finishes before a newer request sets status", async () => {
  const root = await directory();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const calls: boolean[] = [];
  const controller = new AbortController();
  const clearing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const restored = Promise.withResolvers<void>();
  try {
    await markers.remember(event.channelId, threadTs);
    const receive = receiveStatus(
      address,
      "U999",
      markers,
      async (_channel, _ts, working) => {
        calls.push(working);
        if (working) restored.resolve();
        else {
          clearing.resolve();
          await release.promise;
        }
      },
      () => {},
      controller.signal,
    );
    receive({ ...address, version: 1, kind: "threadStatus", ready: true });
    await clearing.promise;
    receive({ ...frame, messageTs: second.messageTs });
    expect(calls).toEqual([false]);
    release.resolve();
    await restored.promise;
    expect(calls).toEqual([false, true]);
  } finally {
    controller.abort();
    release.resolve();
    await rm(root, { recursive: true, force: true });
  }
});

test("every additional reply reasserts status for a queued owner after a plan", async () => {
  const frames: unknown[] = [];
  const tracker = gatewayStatus(
    address,
    async (data) => frames.push(...gatewayStream()(data)),
    new AbortController().signal,
  );
  tracker.startWorking(event);
  tracker.startWorking(second);
  tracker.stopWorking(event, true);
  tracker.stopWorking(event, true);
  tracker.stopWorking(event, true);
  tracker.stopWorking(event);
  expect(frames.slice(2)).toMatchObject(
    Array.from({ length: 3 }, () => ({ messageTs: event.messageTs, working: false })),
  );
  expect(tracker.workingIds.has(second.id)).toBeTrue();
});

test("a rate limited clear keeps its marker and retries without blocking another thread's status", async () => {
  const root = await directory();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const controller = new AbortController();
  const release = Promise.withResolvers<boolean>();
  const shown = Promise.withResolvers<void>();
  const cleared = Promise.withResolvers<void>();
  let attempts = 0;
  try {
    const receive = receiveStatus(
      address,
      "U999",
      markers,
      async (channel, ts, working) => {
        if (working) {
          shown.resolve();
          return;
        }
        if (++attempts === 1) throw Object.assign(new Error("limited"), { code: "RATE_LIMITED", retryAfter: 0.01 });
        expect(await markers.owns(channel, ts)).toBeTrue();
        cleared.resolve();
      },
      () => {},
      controller.signal,
      { retryMs: 5, audience: () => release.promise },
    );
    receive({ ...frame, channelId: "C456", verify: true });
    receive(frame);
    await shown.promise;
    receive({ ...frame, working: false });
    await cleared.promise;
    expect(attempts).toBe(2);
  } finally {
    controller.abort();
    release.resolve(false);
    await rm(root, { recursive: true, force: true });
  }
});

test.each([false, true])("reasserts the new owner after a timed-out clear lands late (restart %s)", async (restart) => {
  const root = await directory();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const first = new AbortController();
  const next = new AbortController();
  const timedOut = Promise.withResolvers<void>();
  const repaired = Promise.withResolvers<void>();
  let visible = false;
  let sets = 0;
  const setStatus = async (_channel: string, _ts: string, working: boolean) => {
    if (!working) {
      timedOut.resolve();
      throw new Error("timeout");
    }
    visible = true;
    // Slack applies the old timed-out clear after accepting the new owner's set.
    if (++sets === 1) visible = false;
    else repaired.resolve();
  };
  try {
    await markers.remember(event.channelId, threadTs);
    const receive = receiveStatus(address, "U999", markers, setStatus, () => {}, first.signal, { retryMs: 20 });
    receive({ ...frame, ready: true });
    await timedOut.promise;
    if (restart) first.abort();
    const current = restart
      ? receiveStatus(address, "U999", markers, setStatus, () => {}, next.signal, { retryMs: 20 })
      : receive;
    current({ ...frame, messageTs: second.messageTs });
    await repaired.promise;
    expect(visible).toBeTrue();
  } finally {
    first.abort();
    next.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("successful admission immediately confirms a provisional owner after a failed recovery lookup", async () => {
  const root = await directory();
  const controller = new AbortController();
  const checked = Promise.withResolvers<void>();
  const shown = Promise.withResolvers<void>();
  try {
    const receive = receiveStatus(
      address,
      "U999",
      reactionMarkers(root, address.teamId, "U999", "status"),
      async () => shown.resolve(),
      () => {},
      controller.signal,
      {
        audience: async () => {
          checked.resolve();
          return false;
        },
      },
    );
    const tracker = gatewayStatus(
      address,
      async (data) => {
        for (const value of gatewayStream()(data)) receive(value);
      },
      controller.signal,
    );
    tracker.restoreOwner(event);
    await checked.promise;
    tracker.startWorking(event);
    await shown.promise;
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("ready cannot overtake the retry of an active owner's restoration", async () => {
  const calls: unknown[] = [];
  let attempts = 0;
  const ready = Promise.withResolvers<void>();
  const controller = new AbortController();
  try {
    const tracker = gatewayStatus(
      address,
      async (data) => {
        if (++attempts === 1) throw new Error("pipe unavailable");
        for (const value of gatewayStream()(data)) {
          calls.push(value);
          if ((value as { ready?: boolean }).ready) ready.resolve();
        }
      },
      controller.signal,
    );
    tracker.restoreOwner(event);
    tracker.statusReady();
    await ready.promise;
    expect(calls).toMatchObject([{ working: true, messageTs: event.messageTs }, { ready: true }]);
  } finally {
    controller.abort();
  }
});

test("a failed follow-up audience check preserves the confirmed owner's refresh", async () => {
  const root = await directory();
  const controller = new AbortController();
  const initial = Promise.withResolvers<void>();
  const refreshed = Promise.withResolvers<void>();
  let calls = 0;
  try {
    const receive = receiveStatus(
      address,
      "U999",
      reactionMarkers(root, address.teamId, "U999", "status"),
      async () => {
        if (++calls === 1) initial.resolve();
        if (calls === 3) refreshed.resolve();
      },
      () => {},
      controller.signal,
      { refreshMs: 15, audience: async () => false },
    );
    receive(frame);
    await initial.promise;
    receive({ ...frame, messageTs: second.messageTs, verify: true });
    await refreshed.promise;
    expect(calls).toBe(3);
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test.each([true, false])("late status writes are reconciled after successful cleanup (restart %s)", async (restart) => {
  const root = await directory();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const first = new AbortController();
  const next = new AbortController();
  const failed = Promise.withResolvers<void>();
  const cleared = Promise.withResolvers<void>();
  const repaired = Promise.withResolvers<void>();
  let visible = false;
  let count = 0;
  const setStatus = async (_channel: string, _ts: string, working: boolean) => {
    if (working) {
      failed.resolve();
      throw new Error("timeout");
    }
    visible = false;
    if (++count === 1) cleared.resolve();
    else repaired.resolve();
  };
  try {
    const receive = receiveStatus(address, "U999", markers, setStatus, () => {}, first.signal, { retryMs: 20 });
    receive(frame);
    await failed.promise;
    receive({ ...frame, working: false });
    await cleared.promise;
    visible = true;
    if (restart) {
      first.abort();
      receiveStatus(address, "U999", markers, setStatus, () => {}, next.signal, { retryMs: 20 })({
        ...frame,
        ready: true,
      });
    }
    await repaired.promise;
    expect(visible).toBeFalse();
  } finally {
    first.abort();
    next.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("a successful clear retry preserves protection from the original clear arriving late", async () => {
  const root = await directory();
  const controller = new AbortController();
  const markers = reactionMarkers(root, address.teamId, "U999", "status");
  const shown = Promise.withResolvers<void>();
  const retried = Promise.withResolvers<void>();
  const restored = Promise.withResolvers<void>();
  let sets = 0;
  let clears = 0;
  try {
    const receive = receiveStatus(
      address,
      "U999",
      markers,
      async (_channel, _ts, working) => {
        if (!working) {
          if (++clears === 1) throw new Error("timeout");
          retried.resolve();
        } else if (++sets === 1) shown.resolve();
        else if (sets === 3) restored.resolve();
      },
      () => {},
      controller.signal,
      { retryMs: 10 },
    );
    receive(frame);
    await shown.promise;
    receive({ ...frame, working: false });
    await retried.promise;
    expect(await markers.owns(event.channelId, threadTs)).toBeTrue();
    receive({ ...frame, messageTs: second.messageTs });
    await restored.promise;
    expect(clears).toBe(2);
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("recovery restores only Supervisor eyes after Slack verifies the audience", async () => {
  const root = await directory();
  const controller = new AbortController();
  const added: string[] = [];
  const shown = Promise.withResolvers<void>();
  try {
    const tracker = gatewayStatus(
      address,
      async (data) => {
        for (const value of gatewayStream()(data)) receive(value);
      },
      controller.signal,
    );
    const receive = receiveStatus(
      address,
      "U999",
      reactionMarkers(root, "T123", "U999", "status"),
      async () => shown.resolve(),
      (data) => {
        for (const value of gatewayStream()(data)) tracker.fallback(value, (item) => added.push(item.id));
      },
      controller.signal,
      { audience: async () => true },
    );
    tracker.restoreOwner({ ...event, supervisor: true });
    tracker.restoreOwner(second);
    await shown.promise;
    expect(added).toEqual([event.id]);
  } finally {
    controller.abort();
    await rm(root, { recursive: true, force: true });
  }
});

test("recovery waits for Channels registration before clearing terminal eyes", async () => {
  const removed: string[] = [];
  let registered = false;
  await recoverWorkingReaction(
    async () => (registered ? { remove: event } : undefined),
    (item) => removed.push(item.id),
    new AbortController().signal,
    () => {
      registered = true;
    },
  );
  expect(removed).toEqual([event.id]);
});
