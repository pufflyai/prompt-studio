import {
  defineHarness,
  type HarnessContext,
  type HarnessExit,
  type HarnessStartInput,
  l10n,
  publishConversationChanges,
  reconcileMessageHistory,
  type SessionMessage,
} from "@pstdio/sdk/extensions";
import {
  beginRun,
  configuredGatewayModels,
  defaultModelId,
  GatewayAdmissionUncertainError,
  stopRun,
  waitForRun,
} from "./gateway";
import { findHermes, supportsLocalInstall, supportsLocalSessions } from "./local-install";
import { startLocal } from "./local-turn";

type Transport = "gateway" | "local";

const getGateway = async (ctx: Pick<HarnessContext, "projectId" | "connections">) =>
  ctx.projectId ? configuredGatewayModels(ctx.connections) : undefined;

async function startGateway(
  ctx: HarnessContext,
  input: HarnessStartInput,
  key: string,
  signal: AbortSignal,
  defaultModel: string | undefined,
) {
  if (!defaultModel) throw new Error("The configured Hermes gateway did not provide a model.");
  signal.throwIfAborted();
  const id = await beginRun(ctx.connections, {
    sessionId: `pstdio-${input.sessionId}`,
    key,
    message: input.prompt,
    model: !input.model || input.model === defaultModelId ? defaultModel : input.model,
  });
  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= stopRun(ctx.connections, id).catch((error) => {
      stopping = undefined;
      throw error;
    }));
  return {
    result: waitForRun(ctx.connections, id, signal, input.approvals).then(
      (outcome) => (outcome.status === "completed" ? outcome.text : undefined),
      async (error) => {
        if (!signal.aborted) {
          try {
            await stop();
          } catch {
            throw new Error(`The Hermes gateway stopped reporting progress. Check run ${id} on that gateway.`);
          }
        }
        throw error;
      },
    ),
    stop,
  };
}

function start(ctx: HarnessContext, input: HarnessStartInput) {
  if (input.attachments?.length) throw new Error("The Hermes harness accepts text prompts.");
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
  const messages = [...input.events.getMessages()];
  const user: SessionMessage = {
    id: crypto.randomUUID(),
    role: "user",
    createdAt: Date.now(),
    parts: [{ type: "text", text: input.prompt }],
  };
  messages.push(user);
  publishConversationChanges(input.events, messages);
  const answer = { id: crypto.randomUUID(), createdAt: Date.now(), role: "assistant" as const };
  const publish = (text: string, evenIfStopped = false) => {
    if (evenIfStopped || !signal.aborted)
      publishConversationChanges(input.events, [...messages, { ...answer, parts: [{ type: "text", text }] }]);
  };

  const admission = (async () => {
    const key = `transport:${input.sessionId}`;
    const saved = await ctx.state.get<Transport>(key);
    signal.throwIfAborted();
    const models = saved === "local" ? undefined : await getGateway(ctx);
    const transport = saved ?? (models === undefined ? "local" : "gateway");
    signal.throwIfAborted();
    const model = input.model === defaultModelId ? undefined : input.model;
    const run =
      transport === "gateway"
        ? await startGateway(ctx, input, user.id, signal, models?.[0]?.id)
        : await startLocal(ctx, { ...input, model, signal }, publish);
    // Stop can settle the provider before the session state write returns.
    void run.result.catch(() => {});
    try {
      if (!saved) await ctx.state.set(key, transport);
    } catch (error) {
      await run.stop().catch(() => {});
      await run.result.catch(() => {});
      throw error;
    }
    return run;
  })();
  let stopping: Promise<void> | undefined;
  const stop = () => {
    stopping ??= admission
      .then(
        (run) => run.stop(),
        (error) => {
          if (error instanceof GatewayAdmissionUncertainError) throw error;
        },
      )
      .catch((error) => {
        stopping = undefined;
        throw error;
      });
    return stopping;
  };
  const onAbort = () => void stop().catch(() => {});
  signal.addEventListener("abort", onAbort, { once: true });
  const done = (async (): Promise<HarnessExit> => {
    try {
      const run = await admission;
      const text = await run.result;
      if (signal.aborted || stopping || !text) return { status: "cancelled" };
      publish(text);
      return { status: "completed" };
    } catch (error) {
      if (error instanceof GatewayAdmissionUncertainError) {
        publish(error.message, true);
        return { status: "failed" };
      }
      if (stopping || signal.aborted) {
        try {
          await stop();
          return { status: "cancelled" };
        } catch {
          ctx.logger.warn("Hermes did not acknowledge Stop.");
        }
      }
      publish(error instanceof Error ? error.message : "Hermes could not complete this turn.");
      return { status: "failed" };
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  })();
  return {
    agentSessionId: `pstdio-${input.sessionId}`,
    done,
    async stop() {
      controller.abort();
      await stop();
    },
    timeoutStrategy: "provider" as const,
  };
}

export const harness = defineHarness({
  id: "hermes",
  label: l10n("hermes.title", "Hermes"),
  cwdRequirement: "optional",
  capabilities: () => ["Approvals"],
  async detect(ctx) {
    try {
      const gateway = await getGateway(ctx);
      if (gateway)
        return gateway.length
          ? { available: true, version: "gateway" }
          : { available: false, reason: "The Hermes gateway did not provide a model." };
      const installation = await findHermes(ctx.process);
      if (!installation)
        return supportsLocalInstall()
          ? { available: true }
          : { available: false, reason: "Local Hermes setup is available on macOS, Linux, and Windows." };
      if (!(await supportsLocalSessions(ctx.process, installation.executable)))
        return {
          available: false,
          reason: "Update Hermes Agent and run Set up Hermes to check its ACP support.",
        };
      return { available: true, version: installation.version };
    } catch {
      return { available: false, reason: "Check the Hermes gateway or local installation in Set up Hermes." };
    }
  },
  async listModels(ctx) {
    const baseline = { id: defaultModelId, name: "Hermes default", isDefault: true };
    const models = await getGateway(ctx).catch(() => undefined);
    return [baseline, ...(models ?? []).filter(({ id }) => id !== defaultModelId).map(({ id }) => ({ id, name: id }))];
  },
  start,
  resume: start,
  recoverMessages: (_ctx, input) => reconcileMessageHistory(input),
});
