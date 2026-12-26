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

test("concurrent shells receive only their own credential and resumes rotate or remove it", async () => {
  const environments = new Map<string, string>();
  const observed: string[] = [];
  const idle = Promise.withResolvers<void>();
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
        observed.push(environments.get(id) ?? "");
        return acceptedPrompt();
      }
      if (path.endsWith("/wait")) await idle.promise;
      if (path.endsWith("/message")) return emptyMessages();
      return new Response(null, { status: 204 });
    },
  });
  const first = await harness.start(ctx, request("host", "first"));
  const second = await harness.start(ctx, request("other", "second"));
  expect(environments.get(first.agentSessionId!)).toBe("first");
  expect(environments.get(second.agentSessionId!)).toBe("second");
  await second.stop();
  expect(environments.get(second.agentSessionId!)).toBe("");
  expect(environments.get(first.agentSessionId!)).toBe("first");
  idle.resolve();
  await Promise.all([first.done, second.done]);
  expect(environments.get(first.agentSessionId!)).toBe("");
  for (const token of ["next", undefined]) {
    const resumed = await harness.resume(ctx, { ...request("host", token), agentSessionId: first.agentSessionId! });
    await resumed.done;
  }
  expect(observed).toEqual(["first", "second", "next", ""]);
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

test.each([
  "accepted",
  "uncertain",
] as const)("rejected steering preserves authority, %s steering clears it before the turn ends", async (outcome) => {
  const messages: unknown[] = [];
  let credential = "";
  let status = 400;
  const idle = Promise.withResolvers<void>();
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/environment")) credential = JSON.parse(String(init?.body)).variables.PSTDIO_INVOCATION_TOKEN;
      if (path.endsWith("/message")) return Response.json({ data: messages, cursor: {} });
      if (path.endsWith("/prompt")) {
        const body = JSON.parse(String(init?.body));
        if (body.delivery === "steer") {
          if (status !== 200) return new Response(null, { status });
          messages.push({
            type: "user",
            id: "steered",
            time: { created: 1 },
            text: body.text,
            metadata: body.metadata,
          });
        }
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
    status = outcome === "accepted" ? 200 : 500;
    expect((await steer()).status).toBe(outcome);
    expect(credential).toBe("");
  } finally {
    messages.length = 0;
    idle.resolve();
    await session.done;
    await harness.dispose!(ctx);
  }
});

test("a replacement server cannot admit a resume prepared on the old connection", async () => {
  let generation = 0;
  let alive = true;
  const prompts: string[] = [];
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    startServer: async () => {
      const current = ++generation;
      return {
        url: `http://localhost:${4095 + current}`,
        get running() {
          return current > 1 || alive;
        },
        dispose: async () => {},
      };
    },
    fetcher: async (url) => {
      const endpoint = new URL(String(url));
      if (endpoint.pathname.endsWith("/message")) {
        if (generation === 1) {
          alive = false;
          throw new Error("fetch failed");
        }
        return emptyMessages();
      }
      if (endpoint.pathname.endsWith("/prompt")) {
        prompts.push(endpoint.port);
        return acceptedPrompt();
      }
      return new Response(null, { status: 204 });
    },
  });
  const resume = async (token: string) =>
    (await harness.resume(ctx, { ...request("host", token), agentSessionId: "native" })).done;
  expect((await resume("first")).status).toBe("failed");
  expect(prompts).toEqual([]);
  await resume("next");
  expect(prompts).toEqual(["4097"]);
  await harness.dispose!(ctx);
});

test("stopping drains a pending history read before an immediate resume takes the session", async () => {
  const reading = Promise.withResolvers<void>();
  const finishRead = Promise.withResolvers<void>();
  const interrupted = Promise.withResolvers<void>();
  const writes: string[] = [];
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/session") return Response.json({ data: { id: "native" } });
      if (path.endsWith("/environment")) writes.push(JSON.parse(String(init?.body)).variables.PSTDIO_INVOCATION_TOKEN);
      if (path.endsWith("/prompt")) return acceptedPrompt();
      if (path.endsWith("/interrupt")) interrupted.resolve();
      if (path.endsWith("/message")) {
        reading.resolve();
        await finishRead.promise;
        return emptyMessages();
      }
      return new Response(null, { status: 204 });
    },
  });
  const first = await harness.start(ctx, request("host", "first"));
  try {
    await reading.promise;
    const replace = async () => {
      await first.stop();
      return harness.resume(ctx, { ...request("host", "second"), agentSessionId: "native" });
    };
    const resumed = replace().catch((error: Error) => error);
    await interrupted.promise;
    await Bun.sleep(0);
    finishRead.resolve();
    const second = await resumed;
    if (second instanceof Error) throw second;
    await second.done;
    expect(writes).toEqual(["first", "", "second", ""]);
  } finally {
    finishRead.resolve();
    await harness.dispose!(ctx);
  }
});

test.each([
  "start",
  "resume",
  "question",
] as const)("stop drains pending %s submission before handing the session to another credential", async (operation) => {
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const interrupted = Promise.withResolvers<void>();
  const posts: string[] = [];
  let credential = "";
  const form = { id: "question", metadata: { kind: "question" }, fields: [{ key: "answer", type: "string" }] };
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/session") return Response.json({ data: { id: "native" } });
      if (path.endsWith("/environment")) credential = JSON.parse(String(init?.body)).variables.PSTDIO_INVOCATION_TOKEN;
      if (path.endsWith("/message")) return emptyMessages();
      if (path.endsWith("/form")) return Response.json({ data: [form] });
      if (path.endsWith("/model") || path.endsWith("/form/question")) {
        // A response already being processed may arrive even after cancellation.
        entered.resolve();
        await finish.promise;
        return Response.json({ data: form });
      }
      if (path.endsWith("/interrupt")) interrupted.resolve();
      if (path.endsWith("/prompt") || path.endsWith("/reply")) {
        posts.push(`${credential}:${JSON.parse(String(init?.body)).text ?? "reply"}`);
        return acceptedPrompt();
      }
      return new Response(null, { status: 204 });
    },
  });
  try {
    const input = { ...request("host", "first"), agentSessionId: "native", model: "local/test" };
    const first =
      operation === "start"
        ? await harness.start(ctx, input)
        : await harness.resume(ctx, {
            ...input,
            questionResponse: operation === "question" ? { answers: [["yes"]] } : undefined,
          });
    await entered.promise;
    let stopped = false;
    const stopping = Promise.resolve(first.stop()).then(() => {
      stopped = true;
    });
    await interrupted.promise;
    await Bun.sleep(0);
    const releasedEarly = stopped;
    finish.resolve();
    await stopping;
    const second = await harness.resume(ctx, {
      ...request("host", "second"),
      agentSessionId: "native",
      prompt: "next",
    });
    await second.done;
    expect({ releasedEarly, posts }).toEqual({ releasedEarly: false, posts: ["second:next"] });
  } finally {
    finish.resolve();
    await harness.dispose!(ctx);
  }
});

test.each([
  "start",
  "resume",
  "question",
] as const)("host cancellation during preparation prevents %s submission", async (operation) => {
  const host = new AbortController();
  const writes: string[] = [];
  const posts: string[] = [];
  const form = { id: "question", metadata: { kind: "question" }, fields: [{ key: "answer", type: "string" }] };
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    fetcher: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/session") return Response.json({ data: { id: "native" } });
      if (path.endsWith("/environment")) {
        const token = JSON.parse(String(init?.body)).variables.PSTDIO_INVOCATION_TOKEN;
        writes.push(token);
        if (token) host.abort();
      }
      if (path.endsWith("/message")) return emptyMessages();
      if (path.endsWith("/form")) return Response.json({ data: [form] });
      if (path.endsWith("/form/question")) return Response.json({ data: form });
      if (path.endsWith("/prompt") || path.endsWith("/reply")) {
        posts.push(path);
        return acceptedPrompt();
      }
      return new Response(null, { status: 204 });
    },
  });
  try {
    const input = { ...request("host", "first"), signal: host.signal, agentSessionId: "native" };
    const session =
      operation === "start"
        ? await harness.start(ctx, input)
        : await harness.resume(ctx, {
            ...input,
            questionResponse: operation === "question" ? { answers: [["yes"]] } : undefined,
          });
    // Let submission run before the host can use the returned handle to stop it.
    await Bun.sleep(0);
    await session.stop();
    await session.done;
    expect(posts).toEqual([]);
    expect(writes).toEqual(["first", ""]);
  } finally {
    await harness.dispose!(ctx);
  }
});

test("a new CLI peer cannot inherit a shell list captured before its shell started", async () => {
  const { createRequestEnvironment } = await import("./request-environment");
  const first = Promise.withResolvers<Response>();
  const finished = Promise.withResolvers<{ status: "completed" }>();
  let calls = 0;
  const row = (pid: number) => ({
    status: "running",
    pid,
    metadata: { sessionID: "session" },
    time: { started: Date.now() + 1 },
  });
  const env = createRequestEnvironment(
    async (_url, init) => {
      if (init?.method === "PUT") return new Response(null, { status: 204 });
      if (++calls === 1) return first.promise;
      return Response.json({ data: [row(2)] });
    },
    async (run) => run("http://localhost", { pid: 3, running: true, url: "http://localhost", dispose: async () => {} }),
  );
  const input = { ...request("host"), bindCli: async () => {} };
  const session = await env.withRequest(input, async (prepare) => {
    await prepare("session");
    return { done: finished.promise, stop: () => {} };
  });
  const a = session.ownsCliShell!([1]);
  const b = session.ownsCliShell!([2]);
  first.resolve(Response.json({ data: [row(1)] }));
  const results = await Promise.all([a, b]);
  finished.resolve({ status: "completed" });
  await session.done;
  expect(results).toEqual([true, true]);
});

test("a slow resume reserves its session but only binds the CLI after history loads", async () => {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let registered = false;
  const harness = createOpencodeHarness(harnessDefaults(), {
    ...serviceOverrides(),
    isPortOpen: async () => false,
    startServer: async () => ({ pid: 42, running: true, url: "http://localhost:4096", dispose: async () => {} }),
    fetcher: async (url) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/message")) {
        entered.resolve();
        await resume.promise;
        return emptyMessages();
      }
      if (path.endsWith("/prompt")) return acceptedPrompt();
      return new Response(null, { status: 204 });
    },
  });
  const input = {
    ...request("host", "unused"),
    agentSessionId: "native",
    bindCli: async () => {
      registered = true;
    },
  };
  const running = harness.resume(ctx, input);
  try {
    await entered.promise;
    expect(registered).toBe(false);
    await expect(harness.resume(ctx, input)).rejects.toThrow("already has an active request");
  } finally {
    resume.resolve();
    await (await running).done;
    await harness.dispose!(ctx);
  }
  expect(registered).toBe(true);
});
