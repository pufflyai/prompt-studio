import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessContext } from "@pstdio/sdk/extensions";
import { fixtureConnections } from "./connections.fixture";
import { buildTranscriptPath, createClaudeCodeHarness } from "./harness";

test("finds native user transcripts when HOME is absent", () => {
  const originalHome = process.env.HOME;
  delete process.env.HOME;
  try {
    expect(buildTranscriptPath("session-id", "/workspace/project")).toBe(
      join(homedir(), ".claude", "projects", "-workspace-project", "session-id.jsonl"),
    );
  } finally {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
  }
});

test.each([
  ["C:\\Users\\Developer\\My Project", "C--Users-Developer-My-Project"],
  ["C:/Users/Developer/My Project", "C--Users-Developer-My-Project"],
  ["\\\\server\\share\\project.name", "--server-share-project-name"],
])("matches Claude transcript encoding for %s", (cwd, directory) => {
  expect(buildTranscriptPath("session-id", cwd)).toBe(
    join(homedir(), ".claude", "projects", directory, "session-id.jsonl"),
  );
});

const ctx: HarnessContext = {
  extensionId: "pstdio.harness-claude-code",
  name: "harness-claude-code",
  connections: fixtureConnections,
  process: {
    ...{
      spawn: () => {
        throw new Error("Unexpected process.spawn in harness fixture");
      },
    },
    run: async () => ({ exitCode: 0, stdout: "2.1.295 (Claude Code)", stderr: "" }),
    runOrThrow: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    spawnDetached: async () => ({}),
  },
  ...{
    targetFiles: {
      readText: async () => {
        throw new Error("Unexpected targetFiles.readText in harness fixture");
      },
    },
  },
  net: { findFreePort: async () => 0 },
  logger: { info: () => {}, warn: () => {}, error: () => {} },
  state: { get: async () => undefined, set: async () => {}, delete: async () => {} },
};

const buildTranscript = (entries: unknown[]) => entries.map((entry) => JSON.stringify(entry)).join("\n");

test("fork remaps native session identities while keeping the original transcript", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "claude-fork-")));
  const originalConfig = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(root, "config");
  const directory = join(process.env.CLAUDE_CONFIG_DIR, "projects", root.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(directory, { recursive: true });
  const sourceId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const answerId = crypto.randomUUID();
  const continuationId = crypto.randomUUID();
  const transcript = buildTranscript([
    { type: "user", uuid: userId, parentUuid: null, sessionId: sourceId, message: { role: "user", content: "Hello" } },
    {
      type: "assistant",
      uuid: answerId,
      parentUuid: userId,
      sessionId: sourceId,
      message: { role: "assistant", content: [{ type: "text", text: "An answer" }] },
    },
    {
      type: "assistant",
      uuid: continuationId,
      parentUuid: answerId,
      sessionId: sourceId,
      message: { role: "assistant", content: [{ type: "text", text: " continued" }] },
    },
    {
      type: "user",
      uuid: crypto.randomUUID(),
      parentUuid: continuationId,
      sessionId: sourceId,
      message: { role: "user", content: "Later question" },
    },
  ]);
  const path = join(directory, `${sourceId}.jsonl`);
  writeFileSync(path, transcript);
  try {
    const harness = createClaudeCodeHarness();
    const fork = await harness.fork!(ctx, {
      sessionId: "host",
      agentSessionId: sourceId,
      cwd: root,
      messageId: `${answerId}-0`,
    });
    expect(fork.agentSessionId).not.toBe(sourceId);
    expect(readFileSync(path, "utf8")).toBe(transcript);
    const copied = readFileSync(join(directory, `${fork.agentSessionId}.jsonl`), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const messages = copied.filter((entry) => entry.type === "user" || entry.type === "assistant");
    expect(messages.map((entry) => entry.sessionId)).toEqual([
      fork.agentSessionId,
      fork.agentSessionId,
      fork.agentSessionId,
    ]);
    expect(messages[0].uuid).not.toBe(userId);
    expect(messages[1].parentUuid).toBe(messages[0].uuid);
    expect(messages.map((entry) => entry.message)).toEqual(
      JSON.parse(`[${transcript.replaceAll("\n", ",")}]`)
        .slice(0, 3)
        .map((entry: { message: unknown }) => entry.message),
    );
    const history = await harness.getMessages!(ctx, { agentSessionId: fork.agentSessionId, cwd: root });
    expect(history).toHaveLength(2);
    expect(history[1].parts).toEqual([{ type: "text", text: "An answer continued" }]);
  } finally {
    if (originalConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = originalConfig;
    rmSync(root, { recursive: true, force: true });
  }
});

describe("claude-code harness getMessages", () => {
  test("keeps the latest entry for duplicate UUIDs", async () => {
    const transcript = buildTranscript([
      {
        type: "user",
        uuid: "user-1",
        message: { role: "user", content: "hello" },
      },
      {
        type: "assistant",
        uuid: "assistant-1",
        message: { role: "assistant", content: [{ type: "text", text: "draft reply" }] },
      },
      {
        type: "assistant",
        uuid: "assistant-1",
        message: { role: "assistant", content: [{ type: "text", text: "final reply" }] },
      },
    ]);

    const harness = createClaudeCodeHarness({ readTranscript: async () => transcript });

    const messages = await harness.getMessages!(ctx, { agentSessionId: "session-1" });

    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe("user");
    expect(messages[1].role).toBe("assistant");
    expect((messages[1].parts[0] as { type: string; text: string }).text).toBe("final reply");
  });

  test("normalizes transcript tool_result entries without creating user tool messages", async () => {
    const transcript = buildTranscript([
      {
        type: "assistant",
        uuid: "assistant-tool-start",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id: "call-1", name: "Read", input: { file: "README.md" } }],
        },
      },
      {
        type: "user",
        uuid: "user-tool-result",
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "call-1", content: "file contents", is_error: false }],
        },
      },
      {
        type: "assistant",
        uuid: "assistant-text",
        message: { role: "assistant", content: [{ type: "text", text: "done" }] },
      },
    ]);

    const harness = createClaudeCodeHarness({ readTranscript: async () => transcript });

    const messages = await harness.getMessages!(ctx, { agentSessionId: "session-1" });

    const userToolMessages = messages.filter(
      (message) => message.role === "user" && message.parts.some((part) => part.type === "tool"),
    );
    expect(userToolMessages).toHaveLength(0);

    const toolMessage = messages.find((message) => message.parts.some((part) => part.type === "tool"));
    expect(toolMessage).toBeDefined();
    expect(toolMessage?.role).toBe("assistant");

    const toolPart = toolMessage?.parts[0] as { type: string; status?: string; callId?: string };

    expect(toolPart.type).toBe("tool");
    expect(toolPart.callId).toBe("call-1");
    expect(toolPart.status).toBe("completed");
  });
});

describe("claude-code harness detection", () => {
  test("lists no models when the CLI is missing", async () => {
    const harness = createClaudeCodeHarness({ detect: async () => ({ available: false }) });
    expect(await harness.listModels!(ctx)).toEqual([]);
  });

  test("serves the cached catalog without probing Claude on every follow-up", async () => {
    let now = 0;
    let probes = 0;
    let discoveries = 0;
    const harness = createClaudeCodeHarness({
      now: () => now,
      detect: async () => ({ available: ++probes === 1 }),
      listModels: async () => {
        discoveries += 1;
        return [{ id: "sonnet-live" }];
      },
    });
    expect((await harness.listModels!(ctx)).map((model) => model.id)).toEqual(["sonnet-live"]);
    expect((await harness.listModels!(ctx)).map((model) => model.id)).toEqual(["sonnet-live"]);
    expect(discoveries).toBe(1);
    expect(probes).toBe(1);
    now += 5 * 60 * 1_000;
    expect(await harness.listModels!(ctx)).toEqual([]);
    expect(probes).toBe(2);
  });
});

test("account changes refresh Claude's model catalog immediately", async () => {
  let discoveries = 0;
  const harness = createClaudeCodeHarness({
    detect: async () => ({ available: true }),
    listModels: async () => [{ id: String(++discoveries), name: "Model" }],
  });
  const accountCtx = {
    ...ctx,
    process: {
      ...ctx.process,
      run: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai" }),
        stderr: "",
      }),
    },
  };
  expect((await harness.listModels!(accountCtx))[0]?.id).toBe("1");
  await harness.authenticate!(
    accountCtx,
    { action: "logout" },
    { signal: new AbortController().signal, request: async () => "", emit: async () => {} },
  );
  expect((await harness.listModels!(accountCtx))[0]?.id).toBe("2");
});

test("start forwards the approval channel to the Claude session", async () => {
  const received: unknown[] = [];
  const approvals = { requestApproval: async () => ({ id: "a", decision: "approve" as const }) };
  const harness = createClaudeCodeHarness({
    startSession: async (input) => {
      received.push(input.approvals);
      return { agentSessionId: "session", done: Promise.resolve({ status: "completed" as const }), stop: () => {} };
    },
  });
  await harness.start(ctx, {
    prompt: "Plan",
    sessionId: "host",
    events: { getMessages: () => [], push() {} },
    approvals,
  } as Parameters<typeof harness.start>[1]);
  expect(received).toHaveLength(1);
  expect(received[0]).toBe(approvals);
});

test("start passes the host's cancel signal to the Claude session", async () => {
  const signals: unknown[] = [];
  const harness = createClaudeCodeHarness({
    startSession: async (input) => {
      signals.push(input.signal);
      return { agentSessionId: "session", done: Promise.resolve({ status: "completed" as const }), stop: () => {} };
    },
  });
  const controller = new AbortController();
  await harness.start(ctx, {
    prompt: "Plan",
    sessionId: "host",
    events: { getMessages: () => [], push() {} },
    signal: controller.signal,
  });
  expect(signals[0]).toBe(controller.signal);
});

test("refuses to launch an outdated Claude Code executable", async () => {
  const harness = createClaudeCodeHarness({
    startSession: async () => {
      throw new Error("The session tried to start");
    },
  });
  const outdated = {
    ...ctx,
    process: {
      ...ctx.process,
      run: async () => ({ exitCode: 0, stdout: "2.1.250 (Claude Code)", stderr: "" }),
    },
  };
  const input = { prompt: "Plan", sessionId: "host", events: { getMessages: () => [], push() {} } };
  const error = "Requires Claude Code 2.1.251 or newer. Found 2.1.250.";
  await expect(harness.start(outdated, input)).rejects.toThrow(error);
  await expect(harness.resume(outdated, { ...input, agentSessionId: "native" })).rejects.toThrow(error);
  const prepared = await harness.prepareOperation!(
    outdated,
    { sessionId: "host", cwd: "/workspace/project" },
    { kind: "command", text: "/plan Add a greeting" },
  );
  await expect(prepared.invoke({ events: input.events, signal: new AbortController().signal })).rejects.toThrow(error);
});

test("draft command discovery shares requests within one folder and refreshes after 30 seconds", async () => {
  let now = 0;
  const folders: string[] = [];
  const harness = createClaudeCodeHarness({
    now: () => now,
    initialize: async (folder) => {
      folders.push(folder);
      if (folder === "/missing") throw new Error("Missing");
      return { commands: [{ name: folder.slice(1) }] };
    },
  });
  const commands = async (cwd: string) =>
    (await harness.getCommandState!(ctx, { cwd })).commands.map(({ name }) => name);
  const [first, second] = await Promise.all([commands("/alpha"), commands("/alpha")]);
  expect(first).toContain("/alpha");
  expect(second).toEqual(first);
  expect(await commands("/beta")).not.toContain("/alpha");
  expect(await commands("/missing")).toEqual(["/plan", "/compact", "/goal"]);
  now += 30_000;
  await commands("/alpha");
  expect(folders).toEqual(["/alpha", "/beta", "/missing", "/alpha"]);
});

test("command discovery does not start an unsupported Claude CLI", async () => {
  let started = false;
  const harness = createClaudeCodeHarness({
    detect: async () => ({ available: false }),
    initialize: async () => {
      started = true;
      return {};
    },
  });
  const result = await harness.getCommandState!(ctx, { cwd: "/project" });
  expect(started).toBe(false);
  expect(result.commands.map(({ name }) => name)).toEqual(["/plan", "/compact", "/goal"]);
});

test("Claude discovery leaves unrelated folders out and passes pagination to the CLI SDK", async () => {
  const harness = createClaudeCodeHarness({
    listSessions: async (opts) => {
      expect(opts).toMatchObject({ dir: "/repo", offset: 50, limit: 50, includeWorktrees: false });
      return ["/repo", "/other"].map((cwd, index) => ({
        sessionId: `session-${index}`,
        cwd,
        summary: "Saved",
        lastModified: 1,
      }));
    },
  });
  expect(await harness.listSessions!(ctx, { cwd: "/repo", cursor: "50" })).toMatchObject({
    sessions: [{ agentSessionId: "session-0", title: "Saved" }],
  });
});
