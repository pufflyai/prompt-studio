import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { AgentModel, HarnessContext, HarnessProvider, HarnessStartInput } from "@pstdio/sdk/extensions";
import { l10n, params, reconcileMessageHistory } from "@pstdio/sdk/extensions";
import { getPiAuthentication, runPiAccountWorker } from "./authentication";
import { detectPi, requirePiCommand } from "./detection";
import { readPiHistory, withSteeredIdentities } from "./history";
import { type PiProcessOptions, piRequest, piRequests } from "./process";
import { startPiTurn } from "./turn";

const thinkingParam = (levels: string[]) =>
  params.select({
    label: l10n("params.thinking", "Thinking"),
    defaultValue: levels.includes("medium") ? "medium" : levels[0]!,
    options: levels.map((value) => ({
      value,
      label: value === "xhigh" ? "XHigh" : value.charAt(0).toUpperCase() + value.slice(1),
    })),
  });

export const createPiHarness = (options: PiProcessOptions = {}) => {
  const operations = new Map<{ stop(): Promise<void> }, string | undefined>();
  const run = (ctx: HarnessContext, input: HarnessStartInput & { agentSessionId?: string }) => {
    input.signal?.throwIfAborted();
    return request(ctx, async (signal) => {
      const command = await requirePiCommand(ctx, { ...options, cwd: input.cwd, signal });
      input.signal?.throwIfAborted();
      const turn = startPiTurn(input, {
        ...command,
        env: {
          ...command.env,
          PSTDIO_SESSION_ID: input.sessionId,
          ...(ctx.projectId ? { PSTDIO_PROJECT_ID: ctx.projectId } : {}),
        },
      });
      operations.set(turn, ctx.projectId);
      void turn.done.finally(() => operations.delete(turn)).catch(() => {});
      return turn.session;
    });
  };
  const request = async <T>(ctx: HarnessContext, action: (signal: AbortSignal) => Promise<T>) => {
    const controller = new AbortController();
    const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    const done = action(signal);
    const operation = {
      stop: async () => {
        controller.abort();
        await done.catch(() => {});
      },
    };
    operations.set(operation, ctx.projectId);
    try {
      return await done;
    } finally {
      operations.delete(operation);
    }
  };
  return {
    id: "pi",
    label: l10n("harness.pi", "Pi"),
    skills: { dir: ".pi/skills", globalDir: ".pi/agent/skills" },
    params: {
      thinking: thinkingParam(["off", "minimal", "low", "medium", "high", "xhigh"]),
    },
    capabilities: () => ["SessionFork"],
    detect: (ctx) => detectPi(ctx, options),
    getAuthentication: (ctx, input) => getPiAuthentication(ctx, input, options),
    authenticate: (ctx, input, channel) =>
      request(ctx, (signal) =>
        runPiAccountWorker({ type: "authenticate", input }, { ...options, signal }, channel),
      ).then(() => {}),
    listModels: (ctx) =>
      request(ctx, async (signal) => {
        if (!(await detectPi(ctx, options)).available) return [];
        signal.throwIfAborted();
        const data = await piRequest("get_available_models", ["--no-session"], { ...options, signal });
        const models = data.models as ReturnType<ModelRuntime["getModels"]>;
        const { getSupportedThinkingLevels } = await import("@earendil-works/pi-ai/models");
        return models.map<AgentModel>((model) => {
          const identity = { id: `${model.provider}/${model.id}`, label: model.name };
          if (!model.reasoning) return { ...identity, paramOverrides: { thinking: null } };
          const levels = getSupportedThinkingLevels(model);
          return { ...identity, paramOverrides: { thinking: levels.length ? thinkingParam(levels) : null } };
        });
      }),
    start: run,
    resume: (ctx, input) => run(ctx, input),
    fork: (ctx, input) =>
      request(ctx, async (signal) => {
        const command = await requirePiCommand(ctx, { ...options, signal, cwd: input.cwd });
        if (input.messageId) {
          const state = await piRequest("get_state", ["--session", input.agentSessionId], command);
          if (typeof state.sessionFile !== "string") throw new Error("Pi did not return its session history file.");
          const { forkPiHistory } = await import("./fork-history");
          return forkPiHistory(state.sessionFile, input.messageId, signal);
        }
        const [cloned, state] = await piRequests(["clone", "get_state"], ["--session", input.agentSessionId], command);
        if (cloned.cancelled) throw new Error("Pi cancelled the conversation fork.");
        if (typeof state.sessionId !== "string") throw new Error("Pi did not return the forked session.");
        return { agentSessionId: state.sessionId };
      }),
    listSessions: async (_ctx: HarnessContext, { cwd }: { cwd?: string }) => {
      if (!cwd) return { sessions: [] };
      const { SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");
      const { resolve, join } = await import("node:path");
      const agentDir = options.env?.PI_CODING_AGENT_DIR;
      const { homedir } = await import("node:os");
      const override = options.env?.PI_CODING_AGENT_SESSION_DIR ?? process.env.PI_CODING_AGENT_SESSION_DIR;
      const configured = override || SettingsManager.create(cwd, agentDir).getSessionDir();
      let directory: string | undefined;
      if (configured) directory = resolve(cwd, configured.replace(/^~(?=[/\\]|$)/, homedir()));
      else if (agentDir) {
        const name = resolve(cwd)
          .replace(/^[/\\]/, "")
          .replace(/[/\\:]/g, "-");
        directory = join(agentDir, "sessions", `--${name}--`);
      }
      const entries = await SessionManager.list(cwd, directory);
      return {
        sessions: entries
          .filter((item) => item.cwd === cwd && item.messageCount > 0)
          .map((item) => ({
            agentSessionId: item.id,
            title: item.name || item.firstMessage.slice(0, 120),
            updatedAt: item.modified.toISOString(),
          })),
      };
    },
    getMessages: (ctx, input) =>
      request(ctx, async (signal) => {
        const command = await requirePiCommand(ctx, { ...options, signal, cwd: input.cwd });
        // Pi also accepts files and ambiguous ID prefixes. Neither is a stable session identity.
        if (input.agentSessionId.endsWith(".jsonl") || /[\\/]/.test(input.agentSessionId))
          throw new Error("Provide the full Pi session ID.");
        const data = await piRequest("get_state", ["--session", input.agentSessionId], command);
        if (data.sessionId !== input.agentSessionId) throw new Error("Provide the full Pi session ID.");
        if (typeof data.sessionFile !== "string") throw new Error("Pi did not return its session history file.");
        return readPiHistory(data.sessionFile);
      }),
    recoverMessages: (_ctx, input) => reconcileMessageHistory(withSteeredIdentities(input)),
    dispose: async (ctx) => {
      await Promise.all(
        [...operations].filter(([, projectId]) => projectId === ctx.projectId).map(([operation]) => operation.stop()),
      );
    },
  } satisfies Omit<HarnessProvider, "ref">;
};
