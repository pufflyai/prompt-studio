import { describe, expect, test } from "bun:test";
import { createOpencodeHarness } from "./harness";
import { ctx, harnessDefaults, serviceOverrides } from "./harness.test-helpers";
import { recordingSink } from "./opencode-session-poller.test-helpers";

type NativeMessage = Record<string, unknown>;

const user = (id: string, text: string, metadata?: Record<string, unknown>): NativeMessage => ({
  type: "user",
  id,
  time: { created: 1 },
  text,
  ...(metadata ? { metadata } : {}),
});

const assistant = (id: string, content: unknown[]): NativeMessage => ({
  type: "assistant",
  id,
  time: { created: 2 },
  agent: "build",
  model: { id: "test", providerID: "local" },
  content,
});

const runningTool = {
  type: "tool",
  id: "call_sleep",
  name: "bash",
  time: { created: 2 },
  state: { status: "running", input: { command: "sleep 20" } },
};

// A native OpenCode server whose first turn runs a long tool until steered input arrives.
const fakeServer = (options: { deliver?: boolean; steerStatus?: number } = {}) => {
  const messages: NativeMessage[] = [];
  const steers: Record<string, unknown>[] = [];
  const idle = Promise.withResolvers<void>();
  const finish = () => {
    messages.push({ type: "idle", id: "msg_idle", time: { created: 5 }, outcome: "succeeded" });
    idle.resolve();
  };
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("/wait")) {
      await idle.promise;
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && url.includes("/prompt")) {
      const body = JSON.parse(init?.body as string);
      if (body.delivery !== "steer") {
        messages.push(user("msg_first", body.text), assistant("msg_working", [runningTool]));
        return Response.json({ data: { id: "msg_first" } });
      }
      steers.push(body);
      if (options.steerStatus) return new Response("refused", { status: options.steerStatus });
      if (options.deliver !== false) {
        // OpenCode takes the input after the running tool finishes.
        setTimeout(() => {
          messages.push(
            user("msg_steered", body.text, body.metadata),
            assistant("msg_reply", [{ type: "text", text: `Reply: ${body.text}` }]),
          );
          finish();
        }, 20);
      }
      return Response.json({ data: { id: "msg_steered" } });
    }
    if (method === "GET" && url.includes("/message")) return Response.json({ data: messages, cursor: {} });
    return new Response(null, { status: 204 });
  };
  return { fetcher, steers, finish };
};

const startTurn = async (server: ReturnType<typeof fakeServer>) => {
  const h = createOpencodeHarness(harnessDefaults(), { ...serviceOverrides(), fetcher: server.fetcher });
  const { sink } = recordingSink();
  const session = await h.resume(ctx, {
    agentSessionId: "oc-1",
    prompt: "run the long task",
    sessionId: "host-1",
    cwd: "/test",
    events: sink,
  });
  // Wait until the poller has published the running turn.
  while (!sink.getMessages().some((message) => message.id === "msg_working")) await Bun.sleep(1);
  return { session, sink };
};

describe("OpenCode steering", () => {
  test("delivers input into the running turn under the host's delivery identity", async () => {
    const server = fakeServer();
    const { session, sink } = await startTurn(server);

    const result = await session.steer!({ deliveryId: "delivery-1", prompt: "also say hi", attachments: [] });

    expect(result).toEqual({ status: "accepted" });
    expect(server.steers).toEqual([
      { text: "also say hi", metadata: { pstdioDeliveryId: "delivery-1" }, delivery: "steer" },
    ]);
    const steered = sink.getMessages().filter((message) => message.id === "delivery-1");
    expect(steered).toHaveLength(1);
    expect(steered[0]).toMatchObject({ role: "user", parts: [{ type: "text", text: "also say hi" }] });
    expect(await session.done).toEqual({ status: "completed" });
    expect(sink.getMessages().at(-1)?.parts[0]).toMatchObject({ type: "text", text: "Reply: also say hi" });
  });

  test("rejects input after the turn has ended", async () => {
    const server = fakeServer();
    const { session } = await startTurn(server);
    server.finish();
    await session.done;

    const result = await session.steer!({ deliveryId: "delivery-2", prompt: "too late", attachments: [] });

    expect(result.status).toBe("rejected");
    expect(server.steers).toHaveLength(0);
  });

  test("reports uncertain delivery when the input never appears before the turn ends", async () => {
    const server = fakeServer({ deliver: false });
    const { session } = await startTurn(server);

    const pending = session.steer!({ deliveryId: "delivery-3", prompt: "lost", attachments: [] });
    while (!server.steers.length) await Bun.sleep(1);
    server.finish();

    expect((await pending).status).toBe("uncertain");
  });

  test("reports uncertain delivery when OpenCode fails with a server error", async () => {
    const server = fakeServer({ steerStatus: 500 });
    const { session } = await startTurn(server);

    const result = await session.steer!({ deliveryId: "delivery-4", prompt: "failed", attachments: [] });

    expect(result.status).toBe("uncertain");
    server.finish();
    await session.done;
  });

  // A refused input was never taken, so the host can queue it as a normal follow-up instead of holding it.
  test("rejects input that OpenCode refuses with a client error", async () => {
    const server = fakeServer({ steerStatus: 400 });
    const { session } = await startTurn(server);

    const result = await session.steer!({ deliveryId: "delivery-5", prompt: "refused", attachments: [] });

    expect(result.status).toBe("rejected");
    server.finish();
    await session.done;
  });
});
