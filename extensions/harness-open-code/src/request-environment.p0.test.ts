import { expect, test } from "bun:test";
import { createOpencodeHarness } from "./harness";
import { ctx, harnessDefaults, serviceOverrides } from "./harness.test-helpers";
import { acceptedPrompt, emptyMessages } from "./native-api.test-helpers";
import { recordingSink } from "./opencode-session-poller.test-helpers";

const request = (sessionId: string, invocationToken?: string) => ({
  sessionId,
  invocationToken,
  prompt: "update",
  events: recordingSink().sink,
});

test("OpenCode Supervisor shells can post Activity and Slack only with their current request", async () => {
  const environments = new Map<string, string>();
  const posts: string[] = [];
  const grants = new Map([
    ["first", "native-1"],
    ["next", "native-1"],
  ]);
  let created = 0;
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/session") return Response.json({ data: { id: `native-${++created}` } });
      const id = path.split("/")[3]!;
      if (path.endsWith("/environment") && init?.method === "PUT") {
        environments.set(id, JSON.parse(String(init.body)).variables.PSTDIO_INVOCATION_TOKEN);
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/prompt")) {
        // Simulate pst forwarding the shell credential to the two protected commands.
        const token = environments.get(id) ?? "";
        for (const command of ["activity", "slack"])
          posts.push(grants.get(token) === id ? `${command}-${token}` : "access_denied");
        return acceptedPrompt();
      }
      if (path.endsWith("/message")) return emptyMessages();
      return new Response(null, { status: 204 });
    },
  });
  const first = await harness.start(ctx, request("host", "first"));
  await first.done;
  expect(environments.get(first.agentSessionId!)).toBe("");
  grants.delete("first");
  for (const token of ["next", undefined, "first"]) {
    const resumed = await harness.resume(ctx, { ...request("host", token), agentSessionId: first.agentSessionId! });
    await resumed.done;
  }
  await (await harness.start(ctx, request("other", "next"))).done;
  expect(posts).toEqual([
    "activity-first",
    "slack-first",
    "activity-next",
    "slack-next",
    ...Array(6).fill("access_denied"),
  ]);
  await harness.dispose!(ctx);
});

test("failed environment setup never echoes the token or admits the prompt", async () => {
  const calls: string[] = [];
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      calls.push(path);
      if (path === "/api/session") return Response.json({ data: { id: "native" } });
      if (init?.redirect !== "error") throw new Error("unsafe redirect");
      return new Response(String(init.body), { status: 400 });
    },
  });
  await expect(harness.start(ctx, request("host", "private"))).rejects.toEqual(
    new Error("OpenCode could not set the session tool environment."),
  );
  expect(calls).toEqual(["/api/session", "/api/session/native/environment", "/api/session/native/environment"]);
  await harness.dispose!(ctx);
});

test("steering refusal preserves the original authority, uncertainty clears it before the turn ends", async () => {
  let credential = "";
  let status = 400;
  const idle = Promise.withResolvers<void>();
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/environment")) credential = JSON.parse(String(init?.body)).variables.PSTDIO_INVOCATION_TOKEN;
      if (path.endsWith("/message")) return emptyMessages();
      if (path.endsWith("/prompt")) {
        if (JSON.parse(String(init?.body)).delivery === "steer") return new Response(null, { status });
        return acceptedPrompt();
      }
      if (path.endsWith("/wait")) await idle.promise;
      return new Response(null, { status: 204 });
    },
  });
  const session = await harness.resume(ctx, { ...request("host", "original"), agentSessionId: "native" });
  try {
    const steer = () => session.steer!({ deliveryId: crypto.randomUUID(), prompt: "update", attachments: [] });
    expect((await steer()).status).toBe("rejected");
    expect(credential).toBe("original");
    await expect(harness.resume(ctx, { ...request("other", "other"), agentSessionId: "native" })).rejects.toThrow(
      "active request",
    );
    expect(credential).toBe("original");
    status = 500;
    expect((await steer()).status).toBe("uncertain");
    expect(credential).toBe("");
  } finally {
    idle.resolve();
    await session.done;
    await harness.dispose!(ctx);
  }
});
