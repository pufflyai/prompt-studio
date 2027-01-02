import type { AgentModel, HarnessContext, HarnessProvider } from "@pstdio/sdk/extensions";
import { l10n, params } from "@pstdio/sdk/extensions";
import { authenticateCodex, getCodexAuthentication } from "./authentication";
import { createCodexRuntime } from "./codex-runtime";
import { codexCommandState, prepareCodexOperation } from "./commands";
import { detectCodex } from "./detection";
import { type GenerateTextInput, generateCodexText } from "./generate-text";
import { snapshotCodexMessageImages } from "./image-items";
import { discoverCodexModels } from "./models";
import { recoverNativeHistory } from "./native-history";
import { approvedPlanKey, readCodexProposedPlan } from "./plan-approval";
import type { ThreadGoal } from "./protocol/v2/ThreadGoal";

const sessionEnv = (
  ctx: HarnessContext,
  { sessionId, invocationToken }: { sessionId: string; invocationToken?: string },
) => ({
  PSTDIO_INVOCATION_TOKEN: invocationToken ?? "",
  PSTDIO_SESSION_ID: sessionId,
  ...(ctx.projectId ? { PSTDIO_PROJECT_ID: ctx.projectId } : {}),
});

type CodexDeps = {
  detect: NonNullable<HarnessProvider["detect"]>;
  listModels: (ctx: HarnessContext) => Promise<AgentModel[]>;
  generateText: typeof generateCodexText;
  now: () => number;
  runtime: ReturnType<typeof createCodexRuntime>;
};

const defaultDeps: Omit<CodexDeps, "runtime"> = {
  detect: detectCodex,
  listModels: discoverCodexModels,
  generateText: generateCodexText,
  now: Date.now,
};

const MODEL_CACHE_TTL_MS = 5 * 60 * 1_000;

export const createCodexHarness = (overrides: Partial<CodexDeps> = {}): Omit<HarnessProvider, "ref"> => {
  const deps = { ...defaultDeps, ...overrides, runtime: overrides.runtime ?? createCodexRuntime() };
  let modelCache: { expiresAt: number; value: Promise<AgentModel[]> } | undefined;

  const listModels = async (ctx: HarnessContext) => {
    if (!(await deps.detect(ctx)).available) return [];
    if (modelCache && modelCache.expiresAt > deps.now()) return modelCache.value;

    const value = deps.listModels(ctx).catch((error) => {
      modelCache = undefined;
      ctx.logger.warn(`Codex model discovery failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    });
    modelCache = { expiresAt: deps.now() + MODEL_CACHE_TTL_MS, value };
    return value;
  };

  return {
    id: "codex",
    label: l10n("harness.codex", "Codex"),
    skills: { dir: ".agents/skills" },
    params: {
      service_tier: params.select({
        label: l10n("harness.codex.service-tier.label", "Speed"),
        description: l10n("harness.codex.service-tier.description", "Fast mode uses more of your Codex allowance."),
        defaultValue: "default",
        options: [
          { label: "Standard", value: "default", icon: "Snail" },
          { label: "Fast", value: "fast", icon: "Zap" },
        ],
      }),
      collaboration_mode: {
        control: "command",
        ...params.select({
          label: "Collaboration",
          defaultValue: "default",
          options: [
            { label: "Default", value: "default" },
            { label: "Planning", value: "plan" },
          ],
        }),
      },
      model_reasoning_effort: params.select({
        label: "Reasoning effort",
        defaultValue: "medium",
        options: [
          { label: "Minimal", value: "minimal", icon: "level-low" },
          { label: "Low", value: "low", icon: "level-low" },
          { label: "Medium", value: "medium", icon: "level-mid" },
          { label: "High", value: "high", icon: "level-high" },
          { label: "XHigh", value: "xhigh", icon: "level-xhigh" },
        ],
      }),
    },

    watchCommandState: (ctx, input, changed) =>
      input.sessionId
        ? deps.runtime.observeCommands({ ...input, env: sessionEnv(ctx, { sessionId: input.sessionId }) }, changed)
        : () => {},
    getCommandState: async (ctx, input) => {
      if (!input.sessionId || !input.agentSessionId) return codexCommandState(input, null);
      const worker = deps.runtime.worker({
        ...input,
        prompt: "",
        events: { getMessages: () => [], push: () => {} },
        env: sessionEnv(ctx, { sessionId: input.sessionId }),
      });
      const result = (await worker.request("thread/goal/get", { threadId: input.agentSessionId })) as {
        goal: ThreadGoal | null;
      };
      const approvedId = await ctx.state.get<string>(approvedPlanKey(input.agentSessionId));
      const plan =
        input.params?.collaboration_mode === "plan"
          ? await readCodexProposedPlan(worker.request, input.agentSessionId, approvedId)
          : undefined;
      const model = plan ? await worker.readModel(input.agentSessionId) : undefined;
      return codexCommandState(input, result.goal, plan, model);
    },
    prepareOperation: (ctx, input, operation) => prepareCodexOperation(input, operation, deps.runtime, ctx),
    // Host-managed worktrees run without provider approvals.
    capabilities: () => ["SessionFork", "ContextUsage"],
    detect: (ctx) => deps.detect(ctx),
    getAuthentication: getCodexAuthentication,
    authenticate: async (ctx, input, channel) => {
      await authenticateCodex(ctx, input, channel);
      await deps.runtime.refreshAuthentication();
      modelCache = undefined;
    },
    listModels,
    fork: async (ctx, input) => ({
      agentSessionId: await deps.runtime.fork({ ...input, env: sessionEnv(ctx, { sessionId: input.sessionId }) }),
    }),

    start: (ctx, input) =>
      deps.runtime.run({
        prompt: input.prompt,
        attachments: input.attachments,
        model: input.model,
        params: input.params,
        cwd: input.cwd,
        env: sessionEnv(ctx, input),
        events: input.events,
        signal: input.signal,
      }),

    resume: (ctx, input) =>
      deps.runtime.run({
        agentSessionId: input.agentSessionId,
        prompt: input.prompt,
        attachments: input.attachments,
        model: input.model,
        params: input.params,
        cwd: input.cwd,
        env: sessionEnv(ctx, input),
        events: input.events,
        signal: input.signal,
        messageOffset: input.messageOffset,
        questionResponse: input.questionResponse,
      }),

    // The pinned extension SDK predates optional history listing.
    ...{
      listSessions: async (ctx: HarnessContext, { cwd, cursor }: { cwd?: string; cursor?: string }) => {
        if (!cwd) throw new Error("A local project folder is required.");
        return deps.runtime.listSessions({
          cwd,
          cursor,
          env: ctx.projectId ? { PSTDIO_PROJECT_ID: ctx.projectId } : {},
        });
      },
    },
    getMessages: async (ctx, input) =>
      snapshotCodexMessageImages(
        await deps.runtime.readMessages({ ...input, env: sessionEnv(ctx, { sessionId: input.agentSessionId }) }),
        input.cwd,
      ),
    recoverMessages: (_ctx, input) => recoverNativeHistory(input),
    // TODO(SDK): drop the spread once the released SDK types `generateText`.
    ...{
      generateText: async (ctx: HarnessContext, input: GenerateTextInput) => {
        const detected = await deps.detect(ctx);
        if (!detected.available) throw new Error(detected.reason ?? "Codex is not available.");
        return deps.generateText(input);
      },
    },
    releaseSession: (ctx, input) => deps.runtime.releaseSession(ctx.projectId, input.sessionId),
    dispose: (ctx) => deps.runtime.disposeScope(ctx.projectId),
  };
};
