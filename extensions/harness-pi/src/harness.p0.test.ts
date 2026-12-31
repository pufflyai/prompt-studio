import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { ProjectTrustStore, SessionManager } from "@earendil-works/pi-coding-agent";
import { resolvePiCommand } from "./cli";
import { piFixture } from "./cli.test-helpers";
import { detectPi } from "./detection";
import { createPiHarness } from "./harness";

// Native worker startup on loaded Intel macOS runners exceeded the five-second
// default and the ten-second allowance for the multi-process fork case.
const intelMac = process.platform === "darwin" && process.arch === "x64";
if (intelMac) setDefaultTimeout(30_000);

let fixture: Awaited<ReturnType<typeof piFixture>>;
afterEach(async () => {
  await fixture?.close();
});

test("Pi lists the configured session directory and filters by workspace", async () => {
  fixture = await piFixture();
  const directory = `${fixture.root}/shared`;
  for (const cwd of [fixture.root, `${fixture.root}/unrelated`]) {
    const session = SessionManager.create(cwd, directory);
    session.appendMessage({ role: "user", content: "Saved question", timestamp: Date.now() });
    session.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: "Answer" }],
      api: "openai-completions",
      provider: "fixture",
      model: "test",
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: Date.now(),
    });
  }
  const harness = createPiHarness({ env: { PI_CODING_AGENT_SESSION_DIR: "shared" } });
  const page = await harness.listSessions(fixture.context, { cwd: fixture.root });
  expect(page.sessions.map((item) => item.title)).toEqual(["Saved question"]);
});

test(
  "fork copies native context without a model request and resumes independently",
  async () => {
    fixture = await piFixture();
    const input = {
      prompt: "Use the tool",
      sessionId: "source",
      cwd: fixture.root,
      model: "fixture/test",
      events: fixture.sink(),
    };
    const source = await fixture.harness.start(fixture.context, input);
    await source.done;
    const original = await fixture.harness.getMessages(fixture.context, {
      agentSessionId: source.agentSessionId!,
      cwd: fixture.root,
    });
    const page = await fixture.harness.listSessions(fixture.context, { cwd: fixture.root });
    expect(page.sessions.some((item) => item.agentSessionId === source.agentSessionId)).toBe(true);
    const selectedIndex = original.findIndex((message) => message.parts.some((part) => part.type === "tool"));
    expect(selectedIndex).toBeGreaterThan(0);
    const prefix = original.slice(0, selectedIndex + 1);
    const laterEvents = fixture.sink(original);
    const later = await fixture.harness.resume(fixture.context, {
      ...input,
      agentSessionId: source.agentSessionId!,
      prompt: "A later question",
      events: laterEvents,
    });
    await later.done;
    const fullHistory = structuredClone(laterEvents.getMessages());
    const requests = fixture.requests.length;
    // Both operations read the completed source. Keep the live snapshot as an independent baseline.
    const [nativeHistory, fork] = await Promise.all([
      fixture.harness.getMessages(fixture.context, {
        agentSessionId: source.agentSessionId!,
        cwd: fixture.root,
      }),
      fixture.harness.fork(fixture.context, {
        sessionId: "source",
        agentSessionId: source.agentSessionId!,
        cwd: fixture.root,
        messageId: prefix.at(-1)!.id,
      }),
    ]);
    expect(nativeHistory).toEqual(fullHistory);
    expect(fork.agentSessionId).not.toBe(source.agentSessionId);
    expect(fixture.requests).toHaveLength(requests);
    expect(await fixture.harness.getMessages(fixture.context, { ...fork, cwd: fixture.root })).toEqual(prefix);
    const resumed = await fixture.harness.resume(fixture.context, {
      ...input,
      ...fork,
      sessionId: "fork",
      prompt: "Another approach",
      events: fixture.sink(prefix),
    });
    await resumed.done;
    expect(
      await fixture.harness.getMessages(fixture.context, { agentSessionId: source.agentSessionId!, cwd: fixture.root }),
    ).toEqual(fullHistory);
  },
  intelMac ? 30_000 : 10_000,
);

test.each(["start", "resume", "getMessages"] as const)("refuses vulnerable Pi during %s", async (action) => {
  fixture = await piFixture();
  const entry = `${fixture.root}/unsupported.ts`;
  const marker = `${fixture.root}/ran`;
  await Bun.write(
    entry,
    `if (process.argv.includes('--version')) console.log('0.78.1');
     else {
       await Bun.write(${JSON.stringify(marker)}, 'ran');
       console.log(JSON.stringify({type:'session',id:'unsupported'}));
       console.log(JSON.stringify({type:'response',id:'request',success:true,data:{sessionFile:'missing'}}));
     }`,
  );
  const harness = createPiHarness({ command: [process.execPath, entry] });
  const input = {
    prompt: "Hello",
    sessionId: "unsupported",
    agentSessionId: "existing",
    cwd: fixture.root,
    events: fixture.sink(),
  };
  await expect(harness[action](fixture.context, input)).rejects.toThrow("Requires Pi 0.79.0");
  expect(await Bun.file(marker).exists()).toBe(false);
});

test("detects the bundled Pi version without initializing the agent", async () => {
  fixture = await piFixture();
  const commands: unknown[] = [];
  const run = fixture.context.process.run;
  fixture.context.process.run = async (input) => {
    commands.push(input.command);
    return run(input);
  };
  const resolved = resolvePiCommand({ which: () => null });
  expect(await detectPi(fixture.context, { ...resolved, env: { ...resolved.env, PI_PACKAGE_DIR: "" } })).toMatchObject({
    available: true,
    version: "1.11.0",
  });
  expect(commands).toEqual([]);
});

test("discovers authenticated Pi models", async () => {
  fixture = await piFixture();
  const [account, detection, models] = await Promise.all([
    fixture.harness.getAuthentication!(fixture.context, { model: "fixture/test" }),
    fixture.harness.detect!(fixture.context),
    fixture.harness.listModels!(fixture.context),
  ]);
  expect(account.status).toBe("signed_in");
  expect(account.providers.find((provider) => provider.id === "fixture")?.canLogout).toBe(false);
  expect(detection).toMatchObject({ available: true, version: "1.11.0" });
  expect(models).toContainEqual({
    id: "fixture/test",
    label: "Local fixture",
    paramOverrides: { thinking: null },
  });
});

test("marks a real provider error as failed", async () => {
  fixture = await piFixture();
  const events = fixture.sink();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "failure",
    sessionId: "failure",
    cwd: fixture.root,
    model: "fixture/test",
    events,
  });
  expect(await session.done).toEqual({ status: "failed" });
  expect(events.getMessages().flatMap((message) => message.parts)).toContainEqual(
    expect.objectContaining({ type: "error", message: expect.stringContaining("Fixture provider failure") }),
  );
});

test("stops active work and scopes extension disposal to its project", async () => {
  fixture = await piFixture();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "wait",
    sessionId: "waiting",
    cwd: fixture.root,
    model: "fixture/test",
    events: fixture.sink(),
  });
  await fixture.harness.dispose!({ ...fixture.context, projectId: "other" });
  await session.stop();
  expect(await session.done).toEqual({ status: "cancelled" });
  expect(() => process.kill(session.pid!, 0)).toThrow();
  const next = await fixture.harness.start(fixture.context, {
    prompt: "wait",
    sessionId: "waiting-again",
    cwd: fixture.root,
    model: "fixture/test",
    events: fixture.sink(),
  });
  await fixture.harness.dispose!(fixture.context);
  expect(await next.done).toEqual({ status: "cancelled" });
});

test("honors request cancellation before and after startup", async () => {
  fixture = await piFixture();
  const controller = new AbortController();
  const input = {
    prompt: "wait",
    sessionId: "cancel",
    cwd: fixture.root,
    model: "fixture/test",
    events: fixture.sink(),
    signal: controller.signal,
  };
  const session = await fixture.harness.start(fixture.context, input);
  controller.abort();
  expect(await session.done).toEqual({ status: "cancelled" });
  expect(() => fixture.harness.start(fixture.context, input)).toThrow();
});

test("passes attachments to Pi and keeps host file metadata during recovery", async () => {
  fixture = await piFixture();
  const events = fixture.sink();
  const attachment = {
    fileId: "file-1",
    fileName: "hello.txt",
    mimeType: "text/plain",
    sizeBytes: 10,
    localPath: `${fixture.root}/hello.txt`,
    url: "/files/file-1",
  };
  const session = await fixture.harness.start(fixture.context, {
    prompt: "Read this",
    sessionId: "attachment",
    cwd: fixture.root,
    model: "fixture/test",
    events,
    attachments: [attachment],
  });
  expect(await session.done).toEqual({ status: "completed" });
  expect(JSON.stringify(fixture.requests[0])).toContain("Hello file");
  const nativeMessages = await fixture.harness.getMessages!(fixture.context, {
    agentSessionId: session.agentSessionId!,
    cwd: fixture.root,
  });
  const recovered = await fixture.harness.recoverMessages!(fixture.context, {
    knownMessages: events.getMessages(),
    nativeMessages,
  });
  expect(recovered).toMatchObject({
    kind: "recovered",
    messages: [
      {
        role: "user",
        parts: [
          { type: "text", text: "Read this" },
          { type: "file", fileId: "file-1" },
        ],
      },
      { role: "assistant" },
    ],
  });
});

test("keeps complete history and unique identities after Pi compacts its model context", async () => {
  fixture = await piFixture();
  const events = fixture.sink();
  const input = { prompt: "First", sessionId: "compact", cwd: fixture.root, model: "fixture/test", events };
  const session = await fixture.harness.start(fixture.context, input);
  await session.done;
  const second = await fixture.harness.resume(fixture.context, {
    ...input,
    prompt: "Second",
    agentSessionId: session.agentSessionId!,
  });
  await second.done;
  const paths = await Array.fromAsync(
    new Bun.Glob("agent/sessions/**/*.jsonl").scan({ cwd: fixture.root, absolute: true }),
  );
  const manager = SessionManager.open(paths[0]);
  const secondUser = manager
    .getEntries()
    .filter((entry) => entry.type === "message" && entry.message.role === "user")[1];
  manager.appendCompaction("Summary of first turn", secondUser.id, 1000);
  const nativeMessages = await fixture.harness.getMessages!(fixture.context, {
    agentSessionId: session.agentSessionId!,
    cwd: fixture.root,
  });
  expect(nativeMessages).toEqual(events.getMessages());
  const recovered = await fixture.harness.recoverMessages!(fixture.context, {
    knownMessages: events.getMessages(),
    nativeMessages,
  });
  expect(recovered).toEqual({ kind: "recovered", messages: events.getMessages() });
});

test.each([false, true])("applies saved project trust %s to native extensions and their history", async (trusted) => {
  fixture = await piFixture();
  await Bun.write(
    `${fixture.root}/.pi/extensions/context.ts`,
    `export default function(pi) { pi.on("before_agent_start", () => ({ message: { customType: "fixture", content: "Visible context", display: true } })); }`,
  );
  new ProjectTrustStore(`${fixture.root}/agent`).set(fixture.root, trusted);
  const events = fixture.sink();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "First",
    sessionId: "custom",
    cwd: fixture.root,
    model: "fixture/test",
    events,
  });
  expect(await session.done).toEqual({ status: "completed" });
  const parts = events.getMessages().flatMap((message) => message.parts);
  const context = { type: "text", text: "Visible context" } as const;
  if (trusted) expect(parts).toContainEqual(context);
  else expect(parts).not.toContainEqual(context);
  const nativeMessages = await fixture.harness.getMessages!(fixture.context, {
    agentSessionId: session.agentSessionId!,
    cwd: fixture.root,
  });
  // Pi timestamps custom messages again when persisting them.
  const identityAndContent = (messages: typeof nativeMessages) => messages.map(({ createdAt, ...message }) => message);
  expect(identityAndContent(nativeMessages)).toEqual(identityAndContent(events.getMessages()));
  const recovered = await fixture.harness.recoverMessages!(fixture.context, {
    knownMessages: events.getMessages(),
    nativeMessages,
  });
  expect(recovered.kind).toBe("recovered");
  if (recovered.kind === "recovered")
    expect(new Set(recovered.messages.map((message) => message.id)).size).toBe(recovered.messages.length);
});

test("the private Pi catalog exposes Claude 5.6 with supported effort choices", async () => {
  fixture = await piFixture();
  await Bun.write(
    `${fixture.root}/agent/auth.json`,
    JSON.stringify({ anthropic: { type: "api_key", key: "fixture" } }),
  );
  const models = await fixture.harness.listModels(fixture.context);
  for (const id of ["anthropic/claude-opus-5-6", "anthropic/claude-sonnet-5-6"]) {
    const thinking = models.find((model) => model.id === id)?.paramOverrides?.thinking;
    expect(thinking).toMatchObject({
      type: "select",
      defaultValue: "medium",
      options: ["low", "medium", "high", "xhigh", "max"].map((value) => expect.objectContaining({ value })),
    });
  }
  expect(models.find((model) => model.id === "anthropic/claude-opus-4-5")?.paramOverrides?.thinking).toMatchObject({
    options: ["off", "minimal", "low", "medium", "high"].map((value) => expect.objectContaining({ value })),
  });
}, 15_000);

test("Pi history requires the full session ID and rejects filenames", async () => {
  fixture = await piFixture();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "Hello",
    sessionId: "history",
    cwd: fixture.root,
    model: "fixture/test",
    events: fixture.sink(),
  });
  await session.done;
  const read = (agentSessionId: string) =>
    fixture.harness.getMessages(fixture.context, { agentSessionId, cwd: fixture.root });
  await expect(read(session.agentSessionId!.slice(0, 8))).rejects.toThrow("full Pi session ID");
  await expect(read("history.jsonl")).rejects.toThrow("full Pi session ID");
  expect((await read(session.agentSessionId!)).length).toBeGreaterThan(0);
});
