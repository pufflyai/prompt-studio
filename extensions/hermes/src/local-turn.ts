import { homedir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import {
  client,
  methods,
  type NewSessionResponse,
  ndJsonStream,
  PROTOCOL_VERSION,
  type PromptResponse,
} from "@agentclientprotocol/sdk";
import type { HarnessContext, HarnessStartInput, ProcessEvent } from "@pstdio/sdk/extensions";
import { findHermes, installHermes, readModel, supportsLocalSessions } from "./local-install";

export function acpOutput(events: AsyncIterable<ProcessEvent>) {
  const iterator = events[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const event = await iterator.next();
        if (event.done) {
          controller.close();
          return;
        }
        if (event.value.type === "stdout") {
          controller.enqueue(event.value.data);
          return;
        }
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

export async function startLocal(ctx: HarnessContext, input: HarnessStartInput, onText: (text: string) => void) {
  if (input.workspace?.executionTarget.kind === "remote")
    throw new Error("Choose a local workspace or configure a Hermes gateway for this project.");
  const signal = input.signal ?? new AbortController().signal;
  signal.throwIfAborted();
  const existing = await findHermes(ctx.process);
  signal.throwIfAborted();
  const installation = existing ?? (await installHermes(ctx.process, signal));
  signal.throwIfAborted();
  if (!existing) {
    const supported = await supportsLocalSessions(ctx.process, installation.executable);
    signal.throwIfAborted();
    if (!supported)
      throw new Error(
        "Hermes Agent is installed, but ACP is unavailable. Run Set up Hermes to check the installation.",
      );
    const model = await readModel(ctx.process, installation.executable);
    signal.throwIfAborted();
    if (!model)
      throw new Error("Hermes Agent is installed. Run Configure Hermes model from the command palette, then retry.");
  }
  const key = `acp-session:${input.sessionId}`;
  const savedId = await ctx.state.get<string>(key);
  const cwd = input.cwd ?? homedir();
  signal.throwIfAborted();
  const child = ctx.process.spawn({
    command: [installation.executable, "acp"],
    cwd,
    workspaceId: input.workspace?.workspaceId,
    lifetime: "extension",
  });
  const stream = ndJsonStream(new WritableStream({ write: (data) => child.write(data) }), acpOutput(child.events()));
  const host = methods.client.session;
  const agent = methods.agent.session;
  let text = "";
  let sending = false;
  let stopRequested = false;
  let cancel: (() => Promise<void>) | undefined;
  const connection = client({ name: "Prompt Studio" })
    .onNotification(host.update, ({ params }) => {
      if (!sending || stopRequested) return;
      const update = params.update;
      if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
        text += update.content.text;
        onText(text);
      }
    })
    .onRequest(host.requestPermission, async ({ params }) => {
      if (input.approvals && !stopRequested) {
        const { decision } = await input.approvals.requestApproval({
          id: crypto.randomUUID(),
          toolUseId: params.toolCall.toolCallId,
          toolName: params.toolCall.title ?? "Hermes tool",
          toolInput: params.toolCall.rawInput,
        });
        const option = params.options.find(
          ({ kind }) => kind === (decision === "approve" ? "allow_once" : "reject_once"),
        );
        if (option) return { outcome: { outcome: "selected", optionId: option.optionId } };
      }
      return { outcome: { outcome: "cancelled" } };
    });
  const result = connection
    .connectWith(stream, async (peer) => {
      await child.started;
      const startup = { cancellationSignal: AbortSignal.timeout(30_000), stopWaitingOnCancel: true };
      await peer.request(methods.agent.initialize, { protocolVersion: PROTOCOL_VERSION }, startup);
      if (stopRequested) return undefined;
      const request = { cwd, mcpServers: [] };
      if (savedId) await peer.request(agent.load, { ...request, sessionId: savedId }, startup);
      const sessionId = savedId ?? (await peer.request<NewSessionResponse>(agent.new, request, startup)).sessionId;
      if (!sessionId) throw new Error("Hermes did not return a session ID.");
      if (!savedId) await ctx.state.set(key, sessionId);
      if (input.model) {
        await peer.request(agent.setConfigOption, { sessionId, configId: "model", value: input.model }, startup);
      }
      if (stopRequested) return undefined;
      cancel = () => peer.notify(agent.cancel, { sessionId });
      sending = true;
      const response = await peer.request<PromptResponse>(agent.prompt, {
        sessionId,
        prompt: [{ type: "text", text: input.prompt }],
      });
      if (response.stopReason === "cancelled") return undefined;
      if (!text.trim()) throw new Error("Hermes returned no reply. Check the provider in Configure Hermes model.");
      return text;
    })
    .finally(async () => {
      await child.kill().catch(() => {});
    });
  return {
    result,
    async stop() {
      stopRequested = true;
      if (!cancel) {
        await child.kill().catch(() => {});
        return;
      }
      const deadline = new AbortController();
      try {
        await Promise.race([
          cancel().then(() => result),
          delay(30_000, undefined, { signal: deadline.signal, ref: false }).then(() => {
            throw new Error("Hermes did not confirm cancellation. Check the native Hermes session.");
          }),
        ]);
      } catch (error) {
        await child.kill().catch(() => {});
        throw error;
      } finally {
        deadline.abort();
      }
    },
  };
}
