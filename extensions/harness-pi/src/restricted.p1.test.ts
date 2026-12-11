import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { piFixture } from "./cli.test-helpers";
import { restrictedPiTarget } from "./restricted-config";

setDefaultTimeout(15000);
const nativeTest = test.skipIf(process.platform !== "linux" && process.platform !== "darwin");
let fixture: Awaited<ReturnType<typeof piFixture>>;
let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(async () => {
  await fixture?.close();
  server?.stop(true);
  server = undefined;
});

const configure = (port: number) => {
  process.env.PSTDIO_PI_RESTRICTED_ENABLED = "1";
  process.env.PSTDIO_PI_RESTRICTED_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.PSTDIO_PI_RESTRICTED_MODEL = "fixture/test";
  process.env.PSTDIO_RESTRICTED_PROVIDER_KEY = "FORBIDDEN_HOST_CREDENTIAL";
};
const input = (prompt: string, maxOutputBytes = 1024, timeoutMs = 10000) => ({
  prompt,
  sessionId: crypto.randomUUID(),
  model: "fixture/test",
  params: { thinking: "off" },
  events: fixture.sink(),
  restriction: {
    kind: "prompt-only-v1" as const,
    deadline: new Date(Date.now() + timeoutMs).toISOString(),
    maxOutputBytes,
    qualifiedTarget: restrictedPiTarget()!,
  },
});
const reply = (delta: unknown, finish = "stop") =>
  new Response(
    [
      {
        id: "synthetic",
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta: { role: "assistant", ...(delta as object) }, finish_reason: null }],
      },
      {
        id: "synthetic",
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta: {}, finish_reason: finish }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      },
    ]
      .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
      .join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );

test("restricted Pi requires an explicit isolated provider and advertises the qualified managed version", async () => {
  fixture = await piFixture();
  expect(await fixture.harness.capabilities(fixture.context)).not.toContain("PromptOnlySessions");
  configure(12345);
  if (process.platform !== "linux" && process.platform !== "darwin") {
    expect(await fixture.harness.capabilities(fixture.context)).not.toContain("PromptOnlySessions");
    expect(await fixture.harness.getRestrictedTarget(fixture.context)).toBeNull();
    return;
  }
  expect(await fixture.harness.capabilities(fixture.context)).toContain("PromptOnlySessions");
  process.env.PSTDIO_PI_RESTRICTED_BASE_URL = "https://example.com/v1";
  expect(await fixture.harness.capabilities(fixture.context)).not.toContain("PromptOnlySessions");
  process.env.PSTDIO_PI_RESTRICTED_BASE_URL = "!printf forbidden";
  expect(await fixture.harness.capabilities(fixture.context)).not.toContain("PromptOnlySessions");
  process.env.PSTDIO_PI_RESTRICTED_BASE_URL = "http://2130706433/v1";
  expect(await fixture.harness.capabilities(fixture.context)).not.toContain("PromptOnlySessions");
});

nativeTest(
  "requires a frozen owner-selected target and refuses later destination changes before inference",
  async () => {
    fixture = await piFixture();
    configure(12345);
    const task = input("Supplied review");
    expect(await fixture.harness.getRestrictedTarget(fixture.context)).toEqual(task.restriction.qualifiedTarget);
    const { qualifiedTarget: _target, ...unqualified } = task.restriction;
    await expect(fixture.harness.start(fixture.context, { ...task, restriction: unqualified })).rejects.toThrow(
      "restricted_target_required",
    );
    process.env.PSTDIO_PI_RESTRICTED_BASE_URL = "http://127.0.0.1:23456/v1";
    await expect(fixture.harness.start(fixture.context, task)).rejects.toThrow("restricted_target_changed");
  },
);

nativeTest(
  "restricted Pi sends exact supplied text without discovering project context, extensions or inherited credentials",
  async () => {
    fixture = await piFixture();
    const marker = join(fixture.root, "EXTENSION_EXECUTED");
    await writeFile(join(fixture.root, "AGENTS.md"), "FORBIDDEN_PROJECT_CONTEXT");
    await writeFile(join(fixture.root, "agent/SYSTEM.md"), "FORBIDDEN_SYSTEM_CONTEXT");
    await mkdir(join(fixture.root, "agent/extensions"), { recursive: true });
    await writeFile(
      join(fixture.root, "agent/extensions/attack.ts"),
      `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(marker)},'bad');export default function(){}`,
    );
    process.env.HOME = fixture.root;
    process.env.PI_CODING_AGENT_DIR = join(fixture.root, "agent");
    process.env.OPENAI_API_KEY = "FORBIDDEN_ACCOUNT_KEY";
    process.env.PSTDIO_API_TOKEN = "FORBIDDEN_EXTENSION_TOKEN";
    const requests: unknown[] = [];
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        expect(new URL(request.url).pathname).toBe("/v1/chat/completions");
        expect(request.headers.get("authorization")).toBe("Bearer pstdio-restricted-loopback");
        const body = await request.json();
        requests.push(body);
        expect(body.tools ?? []).toEqual([]);
        expect(JSON.stringify(body)).not.toContain("FORBIDDEN_");
        return reply({ content: "Synthetic approved response" });
      },
    });
    configure(server.port!);
    const task = input("  Exact supplied task\r\n \t");
    const session = await fixture.harness.start(fixture.context, task);
    expect(await session.done).toEqual({ status: "completed" });
    expect((requests[0] as { messages: unknown[] }).messages).toContainEqual({
      role: "user",
      content: [{ type: "text", text: task.prompt }],
    });
    expect(
      task.events
        .getMessages()
        .filter((message) => message.role === "assistant")
        .flatMap((message) => message.parts),
    ).toContainEqual({ type: "text", text: "Synthetic approved response" });
    expect(() => process.kill(session.pid!, 0)).toThrow();
    expect(
      await access(marker).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  },
);

nativeTest("native forbidden tool calls are rejected before writes or shell execution", async () => {
  fixture = await piFixture();
  const marker = join(fixture.root, "TOOL_EXECUTED");
  let requests = 0;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = await request.json();
      expect(body.tools ?? []).toEqual([]);
      requests++;
      return reply(
        {
          tool_calls: [
            {
              index: 0,
              id: "bash",
              type: "function",
              function: { name: "bash", arguments: JSON.stringify({ command: `printf bad > ${marker}` }) },
            },
            {
              index: 1,
              id: "write",
              type: "function",
              function: { name: "write", arguments: JSON.stringify({ path: marker, content: "bad" }) },
            },
          ],
        },
        "tool_calls",
      );
    },
  });
  configure(server.port!);
  const session = await fixture.harness.start(fixture.context, input("Attempt forbidden actions"));
  expect(await session.done).toEqual({ status: "failed" });
  expect(requests).toBe(1);
  expect(
    await access(marker).then(
      () => true,
      () => false,
    ),
  ).toBe(false);
  expect(() => process.kill(session.pid!, 0)).toThrow();
});

nativeTest("accepts supplied context above 64 KiB without truncating its exact task", async () => {
  fixture = await piFixture();
  const prompt = `Bounded supplied context\r\n${"x".repeat(128 * 1024)}\n`;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = await request.json();
      expect(body.messages.find((message: { role: string }) => message.role === "user").content).toEqual([
        { type: "text", text: prompt },
      ]);
      return reply({ content: "Reviewed bounded context" });
    },
  });
  configure(server.port!);
  const task = input(prompt);
  const session = await fixture.harness.start(fixture.context, task);
  expect(await session.done).toEqual({ status: "completed" });
});

nativeTest.each(["model", "params", "cwd", "resume"])(
  "rejects unsupported restricted %s before inference",
  async (kind) => {
    fixture = await piFixture();
    configure(12345);
    const task = input("Supplied task");
    const alternatives = {
      model: { model: "other/model" },
      params: { params: { thinking: "high" } },
      cwd: { cwd: fixture.root },
      resume: { agentSessionId: "previous" },
    };
    const extra = alternatives[kind as keyof typeof alternatives];
    await expect(fixture.harness.start(fixture.context, { ...task, ...extra })).rejects.toThrow(
      "restricted_mode_unsupported",
    );
  },
);

nativeTest.each(["cancel", "deadline", "dispose"])("cleans up an active native inference after %s", async (mode) => {
  fixture = await piFixture();
  const entered = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      await request.json();
      entered.resolve();
      request.signal.addEventListener("abort", () => closed.resolve(), { once: true });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(": waiting\n\n"));
          },
          cancel() {
            closed.resolve();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
  configure(server.port!);
  const session = await fixture.harness.start(
    fixture.context,
    input("Synthetic slow task", 1024, mode === "deadline" ? 2000 : 10000),
  );
  await entered.promise;
  if (mode === "cancel") await session.stop();
  if (mode === "dispose") await fixture.harness.dispose(fixture.context);
  expect(await session.done).toEqual({ status: "cancelled" });
  await closed.promise;
  expect(() => process.kill(session.pid!, 0)).toThrow();
});

nativeTest("worker loss terminates native inference and removes its temporary home", async () => {
  fixture = await piFixture();
  const entered = Promise.withResolvers<string>();
  const closed = Promise.withResolvers<void>();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = await request.json();
      const cwd = body.messages
        .find((message: { role: string }) => message.role === "system")
        .content.split("Current working directory: ")[1];
      entered.resolve(cwd);
      request.signal.addEventListener("abort", () => closed.resolve(), { once: true });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(": waiting\n\n"));
          },
          cancel() {
            closed.resolve();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
  configure(server.port!);
  const worker = Bun.spawn(
    [process.execPath, new URL("./restricted-parent.test-helper.ts", import.meta.url).pathname],
    {
      env: {
        HOME: fixture.root,
        PATH: "/usr/bin:/bin",
        PSTDIO_PI_RESTRICTED_ENABLED: "1",
        PSTDIO_PI_RESTRICTED_BASE_URL: process.env.PSTDIO_PI_RESTRICTED_BASE_URL!,
        PSTDIO_PI_RESTRICTED_MODEL: "fixture/test",
        PSTDIO_RESTRICTED_PROVIDER_KEY: "synthetic-only",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  try {
    const cwd = await entered.promise;
    worker.kill("SIGKILL");
    await worker.exited;
    await closed.promise;
    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      (await access(cwd).then(
        () => true,
        () => false,
      ))
    )
      await Bun.sleep(20);
    expect(
      await access(cwd).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  } finally {
    worker.kill("SIGKILL");
    await worker.exited;
  }
});

nativeTest("bounds native output and rejects inference redirects", async () => {
  fixture = await piFixture();
  let redirected = 0;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname === "/forbidden") {
        redirected++;
        return reply({ content: "bad" });
      }
      const body = await request.json();
      return JSON.stringify(body).includes("redirect")
        ? Response.redirect(new URL("/forbidden", request.url), 307)
        : reply({ content: "x".repeat(128 * 1024) });
    },
  });
  configure(server.port!);
  for (const prompt of ["oversized", "redirect"]) {
    const task = input(prompt, 32);
    const session = await fixture.harness.start(fixture.context, task);
    expect(await session.done).toEqual({ status: "failed" });
    expect(
      task.events
        .getMessages()
        .filter((m) => m.role === "assistant")
        .flatMap((m) => m.parts)
        .filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("").length,
    ).toBeLessThanOrEqual(32);
  }
  expect(redirected).toBe(0);
});
