import type { NewSessionResponse, PromptResponse, SessionConfigOption } from "@agentclientprotocol/sdk";
import { reconcileMessageHistory } from "pst-api-contracts";
import type {
  HarnessContext,
  HarnessExit,
  HarnessMessagesInput,
  HarnessResumeInput,
  HarnessSession,
  HarnessSessionListInput,
  HarnessSessionPage,
  HarnessStartInput,
  SessionMessage,
} from "pst-api-contracts/extension-kernel";
import { openConnection } from "./connection";
import { createAcpMessages } from "./messages";

type Connection = ReturnType<typeof openConnection>;
const folder = (cwd?: string) => {
  if (!cwd) throw new Error("ACP requires a workspace folder.");
  return cwd;
};

/** Standard ACP v1 operations to spread into a harness. Override any method for agent-specific behavior. */
export const createAcpHarness = (command: string[]) => {
  const inspect = async <T>(ctx: HarnessContext, cwd: string | undefined, fn: (peer: Connection) => Promise<T>) => {
    const peer = openConnection(ctx, command, folder(cwd));
    const timeout = setTimeout(() => void peer.close(), 30000);
    try {
      return await fn(peer);
    } finally {
      clearTimeout(timeout);
      await peer.close();
    }
  };
  const listSessions = (ctx: HarnessContext, input: HarnessSessionListInput): Promise<HarnessSessionPage> =>
    inspect(ctx, input.cwd, async (peer) => {
      const capabilities = await peer.initialize();
      if (!capabilities.loadSession || !capabilities.sessionCapabilities?.list) return { sessions: [] };
      const page = await peer.agent.request("session/list", { cwd: peer.cwd, cursor: input.cursor });
      return {
        sessions: page.sessions
          .filter((s) => s.cwd === peer.cwd)
          .map((s) => ({
            agentSessionId: s.sessionId,
            title: s.title ?? undefined,
            updatedAt: s.updatedAt ?? undefined,
          })),
        nextCursor: page.nextCursor ?? undefined,
      };
    });
  const getMessages = (ctx: HarnessContext, input: HarnessMessagesInput): Promise<SessionMessage[]> =>
    inspect(ctx, input.cwd, async (peer) => {
      if (!(await peer.initialize()).loadSession) throw new Error("This ACP agent cannot replay history.");
      const transcript = createAcpMessages();
      peer.listen({ sessionId: input.agentSessionId, update: transcript.append });
      await peer.agent.request("session/load", { cwd: peer.cwd, sessionId: input.agentSessionId, mcpServers: [] });
      return transcript.history().messages;
    });
  const attach = async (peer: Connection, sessionId?: string) => {
    const capabilities = await peer.initialize();
    const setup = { cwd: peer.cwd, mcpServers: [] };
    if (!sessionId) {
      const session = await peer.agent.request<NewSessionResponse>("session/new", setup);
      if (!session.sessionId) throw new Error("The agent did not return an ACP session ID.");
      return session;
    }
    // During reattachment the caller already has a checkpoint. Only stream the new turn.
    if (!capabilities.sessionCapabilities?.resume && !capabilities.loadSession)
      throw new Error("This ACP agent cannot resume a disconnected session.");
    const method = capabilities.sessionCapabilities?.resume ? "session/resume" : "session/load";
    const { configOptions } = await peer.agent.request<{ configOptions?: SessionConfigOption[] | null }>(method, {
      ...setup,
      sessionId,
    });
    return { sessionId, configOptions };
  };
  const run = async (ctx: HarnessContext, input: HarnessStartInput | HarnessResumeInput): Promise<HarnessSession> => {
    input.signal?.throwIfAborted();
    const resume = "agentSessionId" in input ? input : undefined;
    const peer = openConnection(ctx, command, folder(input.cwd), input.sessionId);
    const abort = () => void peer.close();
    input.signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 30000);
    try {
      const { sessionId: agentSessionId, configOptions } = await attach(peer, resume?.agentSessionId);
      if (input.model) {
        const selector = configOptions?.find(
          (option) => option.type === "select" && (option.category === "model" || option.id === "model"),
        );
        if (!selector) throw new Error("The agent does not offer model selection for this session.");
        if (selector.currentValue !== input.model)
          await peer.agent.request("session/set_config_option", {
            sessionId: agentSessionId,
            configId: selector.id,
            value: input.model,
          });
      }
      clearTimeout(timeout);
      input.signal?.throwIfAborted();
      const stream = createAcpMessages(input.events, resume?.messageOffset);
      const prompt = { type: "text" as const, text: input.prompt };
      stream.append({ sessionUpdate: "user_message_chunk", content: prompt });
      peer.listen({
        sessionId: agentSessionId,
        approvals: input.approvals,
        update: (update) => {
          if (update.sessionUpdate !== "user_message_chunk") stream.append(update);
        },
      });
      let stopped = false;
      const done = (async (): Promise<HarnessExit> => {
        try {
          const result = await peer.agent.request<PromptResponse>("session/prompt", {
            sessionId: agentSessionId,
            prompt: [prompt],
          });
          if (stopped || result.stopReason === "cancelled") return { status: "cancelled" };
          return { status: result.stopReason === "end_turn" ? "completed" : "failed" };
        } catch {
          return { status: stopped || input.signal?.aborted ? "cancelled" : "failed" };
        } finally {
          input.signal?.removeEventListener("abort", abort);
          await peer.close();
        }
      })();
      const stop = async () => {
        if (stopped || peer.signal.aborted) return;
        stopped = true;
        const force = setTimeout(abort, 1500);
        try {
          void peer.agent.notify("session/cancel", { sessionId: agentSessionId }).catch(abort);
          await done;
        } finally {
          clearTimeout(force);
        }
      };
      return { agentSessionId, done, stop };
    } catch (error) {
      clearTimeout(timeout);
      input.signal?.removeEventListener("abort", abort);
      await peer.close();
      throw error;
    }
  };
  return {
    listSessions,
    getMessages,
    start: run,
    resume: run,
    recoverMessages: (_ctx: HarnessContext, input: Parameters<typeof reconcileMessageHistory>[0]) =>
      reconcileMessageHistory(input, { preserveMessageBoundaries: true }),
  };
};
