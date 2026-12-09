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
import { beginRun, configuredGatewayModels, defaultModelId, stopRun, waitForRun } from "./gateway";
import { findHermes, setupMessage, supportsLocalSessions } from "./local-install";
import { startLocal } from "./local-turn";

type Transport = "gateway" | "local";

const getGateway = async (ctx: Pick<HarnessContext, "projectId" | "connections">) =>
  ctx.projectId ? configuredGatewayModels(ctx.connections) : undefined;

async function startGateway(ctx: HarnessContext, input: HarnessStartInput, key: string, signal: AbortSignal) {
  const models = await configuredGatewayModels(ctx.connections);
  if (!models?.length) throw new Error("The configured Hermes gateway did not provide a model.");
  signal.throwIfAborted();
  const id = await beginRun(ctx.connections, {
    sessionId: `pstdio-${input.sessionId}`,
    key,
    message: input.prompt,
    model: !input.model || input.model === defaultModelId ? models[0]?.id : input.model,
  });
  return {
    result: waitForRun(ctx.connections, id, signal).then((outcome) =>
      outcome.status === "completed" ? outcome.text : undefined,
    ),
    stop: () => stopRun(ctx.connections, id),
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
  const publish = (text: string) => {
    if (!signal.aborted)
      publishConversationChanges(input.events, [...messages, { ...answer, parts: [{ type: "text", text }] }]);
  };

  const admission = (async () => {
    const key = `transport:${input.sessionId}`;
    const saved = await ctx.state.get<Transport>(key);
    const transport = saved ?? ((await getGateway(ctx)) === undefined ? "local" : "gateway");
    signal.throwIfAborted();
    const model = input.model === defaultModelId ? undefined : input.model;
    const run =
      transport === "gateway"
        ? await startGateway(ctx, input, user.id, signal)
        : await startLocal(ctx, { ...input, model, signal }, publish);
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
        () => undefined,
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
      await stop();
      controller.abort();
    },
    timeoutStrategy: "provider" as const,
  };
}

export const harness = defineHarness({
  id: "hermes",
  label: l10n("hermes.title", "Hermes"),
  cwdRequirement: "optional",
  capabilities: () => [],
  async detect(ctx) {
    try {
      const gateway = await getGateway(ctx);
      if (gateway)
        return gateway.length
          ? { available: true, version: "gateway" }
          : { available: false, reason: "The Hermes gateway did not provide a model." };
      const installation = await findHermes(ctx.process);
      if (!installation) return { available: false, reason: setupMessage };
      if (!(await supportsLocalSessions(ctx.process, installation.executable)))
        return {
          available: false,
          reason: "Update Hermes Agent to use its local session protocol, then run Set up Hermes.",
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
