import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  AgentModel,
  HarnessApprovalChannel,
  HarnessContext,
  HarnessProvider,
  HarnessSession,
  HarnessStartInput,
} from "@pstdio/sdk/extensions";
import { l10n, params } from "@pstdio/sdk/extensions";
import { authenticateClaude, getClaudeAuthentication } from "./authentication";
import { claudeCommandState, prepareClaudeOperation } from "./commands";
import { detectClaude, requireSupportedClaude } from "./detection";
import { type GenerateTextInput, generateClaudeText } from "./generate-text";
import { recoverClaudeMessages } from "./history-reconciliation";
import { initializeClaude } from "./initialize";
import { discoverClaudeModels } from "./models";
import { getClaudeForkMessageId, normalizeClaudeCodeMessages } from "./normalize-transcript";
import { resumeClaudeCodeSession, startClaudeCodeSession } from "./spawn";
import type { ClaudeCodeTranscriptEntry } from "./types";

export const buildTranscriptPath = (agentSessionId: string, cwd?: string) => {
  const projectDir = cwd ?? process.cwd();
  const sanitized = projectDir.replace(/[^a-zA-Z0-9]/g, "-");
  return join(
    process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"),
    "projects",
    sanitized,
    `${agentSessionId}.jsonl`,
  );
};

const defaultReadTranscript = async (agentSessionId: string, cwd?: string) => {
  return readFileSync(buildTranscriptPath(agentSessionId, cwd), "utf8");
};

const isValidEntry = (parsed: unknown): parsed is ClaudeCodeTranscriptEntry => {
  if (!parsed || typeof parsed !== "object") return false;

  const record = parsed as Record<string, unknown>;

  if (typeof record.uuid !== "string" || record.uuid.length === 0) return false;
  if (!record.message) return false;

  return true;
};

type QueuedCommandRecord = {
  type?: string;
  attachment?: {
    type?: string;
    source_uuid?: string;
    prompt?: unknown;
    timestamp?: string;
    origin?: { kind?: string };
    isMeta?: boolean;
  };
} | null;

// Claude saves input that arrives mid-turn as a queued-command attachment rather than a user entry.
const queuedCommandEntry = (parsed: unknown) => {
  const record = parsed as QueuedCommandRecord;
  const queued = record?.type === "attachment" ? record.attachment : undefined;
  if (queued?.type !== "queued_command" || typeof queued.source_uuid !== "string") return undefined;
  // A person's input can be saved as text blocks instead of a string.
  if (typeof queued.prompt !== "string" && !Array.isArray(queued.prompt)) return undefined;
  return {
    uuid: queued.source_uuid,
    type: "user",
    timestamp: queued.timestamp,
    message: { role: "user", content: queued.prompt },
    // Task wake-ups and agent hand-backs queued mid-turn are not submissions. Keeping these
    // flags lets normalization drop them, so recovery does not split the turn and repeat it.
    ...(queued.origin ? { origin: queued.origin } : {}),
    ...(queued.isMeta ? { isMeta: true } : {}),
  };
};

export const parseTranscript = (content: string): ClaudeCodeTranscriptEntry[] => {
  if (!content.trim()) return [];

  const seen = new Map<string, number>();
  const entries: ClaudeCodeTranscriptEntry[] = [];

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      const raw = JSON.parse(trimmed) as unknown;
      const parsed = queuedCommandEntry(raw) ?? raw;

      if (!isValidEntry(parsed)) continue;
      const existingIndex = seen.get(parsed.uuid);

      if (existingIndex !== undefined) {
        entries[existingIndex] = parsed;
        continue;
      }

      seen.set(parsed.uuid, entries.length);
      entries.push(parsed);
    } catch {
      // skip malformed lines
    }
  }

  return entries;
};

const sessionEnv = (ctx: HarnessContext, sessionId: string) => ({
  PSTDIO_SESSION_ID: sessionId,
  ...(ctx.projectId ? { PSTDIO_PROJECT_ID: ctx.projectId } : {}),
});

type ClaudeCodeDeps = {
  detect: NonNullable<HarnessProvider["detect"]>;
  startSession: (input: Parameters<typeof startClaudeCodeSession>[0]) => Promise<HarnessSession>;
  listModels: (ctx: HarnessContext) => Promise<AgentModel[]>;
  initialize: (cwd: string) => Promise<Record<string, unknown>>;
  generateText: typeof generateClaudeText;
  now: () => number;
  listSessions: typeof import("@anthropic-ai/claude-agent-sdk").listSessions;
  readTranscript: (agentSessionId: string, cwd?: string) => Promise<string>;
};

const defaultDeps: ClaudeCodeDeps = {
  detect: detectClaude,
  startSession: startClaudeCodeSession,
  listModels: discoverClaudeModels,
  initialize: initializeClaude,
  generateText: generateClaudeText,
  now: Date.now,
  listSessions: async (options) => (await import("@anthropic-ai/claude-agent-sdk")).listSessions(options),
  readTranscript: defaultReadTranscript,
};

const MODEL_CACHE_TTL_MS = 5 * 60 * 1_000;

export const createClaudeCodeHarness = (overrides: Partial<ClaudeCodeDeps> = {}): Omit<HarnessProvider, "ref"> => {
  const deps = { ...defaultDeps, ...overrides };
  let modelCache: { expiresAt: number; value: Promise<AgentModel[]> } | undefined;

  const folders = new Map<string, { expiresAt: number; value: Promise<unknown> }>();
  const listCommands = (ctx: HarnessContext, cwd: string) => {
    const now = deps.now();
    for (const [path, entry] of folders) if (entry.expiresAt <= now) folders.delete(path);
    const cached = folders.get(cwd);
    if (cached) return cached.value;
    const value = Promise.resolve(deps.detect(ctx))
      .then(async ({ available }) => (available ? (await deps.initialize(cwd)).commands : []))
      .catch((error) => {
        ctx.logger.warn(`Claude command discovery failed: ${error instanceof Error ? error.message : String(error)}`);
        return [];
      });
    folders.set(cwd, { expiresAt: now + 30_000, value });
    return value;
  };

  const listModels = async (ctx: HarnessContext) => {
    // Follow-up settings reuse the catalog. Starting a turn checks the CLI separately.
    if (modelCache && modelCache.expiresAt > deps.now()) return modelCache.value;
    if (!(await deps.detect(ctx)).available) return [];

    const value = deps.listModels(ctx).catch((error) => {
      modelCache = undefined;
      ctx.logger.warn(`Claude model discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    });
    modelCache = { expiresAt: deps.now() + MODEL_CACHE_TTL_MS, value };
    return value;
  };

  return {
    id: "claude-code",
    label: l10n("harness.claudeCode", "Claude Code"),
    skills: { dir: ".claude/skills" },
    params: {
      permission_mode: {
        control: "command",
        ...params.select({
          label: "Permission mode",
          defaultValue: "bypassPermissions",
          options: [
            { label: "Default", value: "bypassPermissions" },
            { label: "Planning", value: "plan" },
          ],
        }),
      },
      thinking: params.select({
        label: "Thinking",
        defaultValue: "medium",
        options: [
          { label: "Low", value: "low", icon: "level-low" },
          { label: "Medium", value: "medium", icon: "level-mid" },
          { label: "High", value: "high", icon: "level-high" },
          { label: "XHigh", value: "xhigh", icon: "level-xhigh" },
          { label: "Max", value: "max", icon: "flame" },
        ],
      }),
    },

    capabilities: () => ["SessionFork", "ContextUsage", "Approvals"],
    detect: (ctx) => deps.detect(ctx),
    getAuthentication: getClaudeAuthentication,
    authenticate: async (ctx, input, channel) => {
      await authenticateClaude(ctx, input, channel);
      folders.clear();
      modelCache = undefined;
    },
    listModels,
    fork: async (_ctx, input) => {
      const { forkSession } = await import("@anthropic-ai/claude-agent-sdk");
      const upToMessageId = input.messageId
        ? getClaudeForkMessageId(
            parseTranscript(await deps.readTranscript(input.agentSessionId, input.cwd)),
            input.messageId,
          )
        : undefined;
      const result = await forkSession(input.agentSessionId, { dir: input.cwd, upToMessageId });
      return { agentSessionId: result.sessionId };
    },
    getCommandState: async (ctx, input) =>
      claudeCommandState(input, input.cwd ? await listCommands(ctx, input.cwd) : []),
    prepareOperation: (ctx, input, operation) =>
      prepareClaudeOperation(input, operation, {
        projectId: ctx.projectId,
        requireCommand: (signal) => requireSupportedClaude(ctx, signal),
      }),

    // Hosts from PS-1197 on pass approvals on start too. Drop the widened type once a released SDK
    // declares `approvals` on HarnessStartInput.
    start: async (ctx, input: HarnessStartInput & { approvals?: HarnessApprovalChannel }) =>
      deps.startSession({
        command: await requireSupportedClaude(ctx, input.signal),
        prompt: input.prompt,
        attachments: input.attachments,
        model: input.model,
        params: input.params,
        cwd: input.cwd,
        env: sessionEnv(ctx, input.sessionId),
        events: input.events,
        questions: input.questions,
        approvals: input.approvals,
        turns: input.turns,
        signal: input.signal,
      }),

    resume: async (ctx, input) =>
      resumeClaudeCodeSession({
        command: await requireSupportedClaude(ctx, input.signal),
        agentSessionId: input.agentSessionId,
        prompt: input.prompt,
        attachments: input.attachments,
        model: input.model,
        params: input.params,
        cwd: input.cwd,
        env: sessionEnv(ctx, input.sessionId),
        events: input.events,
        messageOffset: input.messageOffset,
        questions: input.questions,
        approvals: input.approvals,
        turns: input.turns,
        signal: input.signal,
      }),

    listSessions: async (_ctx, { cwd, cursor }) => {
      if (!cwd) return { sessions: [] };
      const offset = Number(cursor ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid session offset.");
      const items = await deps.listSessions({
        dir: cwd,
        limit: 50,
        offset,
        includeWorktrees: false,
        includeProgrammatic: true,
      });
      return {
        sessions: items
          .filter((item) => !item.cwd || item.cwd === cwd)
          .map((item) => ({
            agentSessionId: item.sessionId,
            title: item.customTitle || item.summary || item.firstPrompt?.slice(0, 120),
            updatedAt: new Date(item.lastModified).toISOString(),
          })),
        nextCursor: items.length === 50 ? String(offset + 50) : undefined,
      };
    },
    getMessages: async (_ctx, input) => {
      const content = await deps.readTranscript(input.agentSessionId, input.cwd);
      return normalizeClaudeCodeMessages(parseTranscript(content));
    },
    recoverMessages: (_ctx, input) => recoverClaudeMessages(input),
    // TODO(SDK): drop the spread once the released SDK types `generateText`.
    ...{
      generateText: async (ctx: HarnessContext, input: GenerateTextInput) =>
        deps.generateText(input, [await requireSupportedClaude(ctx, input.signal)]),
    },
  };
};
