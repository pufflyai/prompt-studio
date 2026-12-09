import {
  defineHarness,
  type HarnessContext,
  type HarnessExit,
  type HarnessStartInput,
  publishConversationChanges,
  reconcileMessageHistory,
  type SessionMessage,
} from "@pstdio/sdk/extensions";
import { complete, listModels, setupMessage } from "./gateway";

function start(ctx: HarnessContext, input: HarnessStartInput) {
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
  const previous = [...input.events.getMessages()];
  const user: SessionMessage = {
    id: crypto.randomUUID(),
    role: "user",
    parts: [{ type: "text", text: input.prompt }],
  };
  const conversation = [...previous, user];
  publishConversationChanges(input.events, conversation);
  const done = (async (): Promise<HarnessExit> => {
    try {
      const text = await complete(ctx.connections, {
        sessionId: input.sessionId,
        key: user.id,
        message: input.prompt,
        model: input.model,
        signal,
      });
      signal.throwIfAborted();
      publishConversationChanges(input.events, [
        ...conversation,
        { id: crypto.randomUUID(), role: "assistant", parts: [{ type: "text", text }] },
      ]);
      return { status: "completed" };
    } catch (error) {
      if (signal.aborted) return { status: "cancelled" };
      publishConversationChanges(input.events, [
        ...conversation,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          parts: [{ type: "text", text: `Hermes could not reply. ${setupMessage}` }],
        },
      ]);
      ctx.logger.warn("Hermes gateway turn failed", { error: String(error) });
      return { status: "failed" };
    }
  })();
  return {
    agentSessionId: input.sessionId,
    done,
    stop: () => controller.abort(),
    timeoutStrategy: "provider" as const,
  };
}

export const harness = defineHarness({
  id: "hermes",
  label: "Hermes",
  cwdRequirement: "optional",
  capabilities: () => [],
  async detect(ctx) {
    const models = await listModels(ctx.connections).catch(() => []);
    if (!models.length) return { available: false, reason: setupMessage };
    return { available: true, version: "gateway" };
  },
  async listModels(ctx) {
    const models = await listModels(ctx.connections).catch(() => []);
    return models.map(({ id }) => ({ id, name: id }));
  },
  start,
  resume: start,
  recoverMessages: (_ctx, input) => reconcileMessageHistory(input),
});
