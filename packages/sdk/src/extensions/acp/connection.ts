import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
} from "@agentclientprotocol/sdk";
import type { HarnessApprovalChannel, HarnessContext } from "pst-api-contracts/extension-kernel";

interface Listener {
  sessionId: string;
  update(update: SessionUpdate): void;
  approvals?: HarnessApprovalChannel;
}

const permission = async (
  req: RequestPermissionRequest,
  channel?: HarnessApprovalChannel,
): Promise<RequestPermissionResponse> => {
  const { toolCall, options } = req;
  const cancelled = { outcome: { outcome: "cancelled" as const } };
  const allow = options.find((option) => option.kind === "allow_once");
  if (!channel || !allow) return cancelled;
  const response = await channel.requestApproval({
    id: crypto.randomUUID(),
    toolName: `${toolCall.title || toolCall.name || "Tool"} — ${allow.name}`,
    toolInput: {
      input: toolCall.rawInput,
      content: toolCall.content,
      locations: toolCall.locations,
      reason: toolCall._meta?.approval_reason,
    },
    toolUseId: toolCall.toolCallId,
  });
  const choice = response.decision === "approve" ? allow : options.find((option) => option.kind === "reject_once");
  if (!choice) return cancelled;
  return { outcome: { outcome: "selected", optionId: choice.optionId } };
};

export const openConnection = (ctx: HarnessContext, command: string[], cwd: string, sessionId?: string) => {
  // Child creation, environment filtering, and process-tree cleanup stay with the host.
  const env: Record<string, string> = {};
  if (ctx.projectId) env.PSTDIO_PROJECT_ID = ctx.projectId;
  if (sessionId) env.PSTDIO_SESSION_ID = sessionId;
  const child = ctx.process.spawn({ command, cwd, env });
  let listener: Listener | undefined;
  const output = new WritableStream<Uint8Array>({ write: (bytes) => child.write(bytes) });
  const events = child.events()[Symbol.asyncIterator]();
  const input = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const { value, done } = await events.next();
        if (done || value.type === "exit") {
          controller.close();
          return;
        }
        if (value.type === "stdout") {
          controller.enqueue(value.data);
          return;
        }
      }
    },
    async cancel() {
      await events.return?.();
    },
  });
  const connection = client()
    .onNotification("session/update", ({ params }) => {
      if (listener?.sessionId === params.sessionId) listener.update(params.update);
    })
    .onRequest("session/request_permission", ({ params }) => {
      const active = listener;
      return permission(params, active?.sessionId === params.sessionId ? active.approvals : undefined);
    })
    .connect(ndJsonStream(output, input));
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      listener = undefined;
      connection.close();
      await child.kill();
    })());
  const agent = connection.agent;
  const initialize = async () => {
    await child.started;
    const response = await agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: "pstdio", version: "1" },
    });
    if (response.protocolVersion !== PROTOCOL_VERSION) throw new Error("Unsupported ACP protocol version.");
    return response.agentCapabilities ?? {};
  };
  return {
    agent,
    initialize,
    close,
    closed: connection.closed,
    signal: connection.signal,
    cwd,
    listen: (value?: Listener) => {
      listener = value;
    },
  };
};
