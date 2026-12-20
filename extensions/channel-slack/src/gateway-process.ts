import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { readGatewayIngress } from "./gateway-ingress";
import { encodeGatewayFrame, gatewayStream, readGatewayHealth, slackTokenVariable } from "./gateway-protocol";
import { gatewayReactions, reactionWarning } from "./gateway-reactions";
import { gatewayStatus } from "./gateway-status";
import { gatewayRequests } from "./gateway-transport";
import { slackAppTokenVariable } from "./slack-ingress";
import type { Inbound } from "./status-event";

export type Connection = {
  teamId: string;
  generation: number;
  workspaceId: string;
  inboundAppId?: string;
  router: string;
};
type Health = "offline" | "verified" | "credential_unavailable" | "workspace_unavailable" | "wrong_workspace";
const receive = commandRef<{ request: unknown }, { disposition: string; remove?: Inbound }>({
  extensionId: "pstdio.channels",
  id: "receive-v1",
});
export type Live = {
  connection: Connection;
  workerId: string;
  reactionTransport: ReturnType<typeof gatewayRequests>;
  transport: ReturnType<typeof gatewayRequests>;
  working: ReturnType<typeof gatewayStatus>;
  reactions: ReturnType<typeof gatewayReactions>;
  renew: () => void;
  stop: () => void;
};
export const gateways = new Map<string, Live>();
const gatewayArgument = "--channels-gateway";

// Start the prepared module itself so the child uses the same bundled dependencies as the extension.
if (Bun.main === import.meta.path && process.argv[2] === gatewayArgument) {
  const { runGatewayProgram } = await import("./gateway");
  process.exitCode = await runGatewayProgram(process.argv.slice(3));
}

export const runGateway = async (ctx: CommandContext, running: Connection, rootPath: string, workerId: string) => {
  const { generation, teamId, inboundAppId } = running;
  const address = { generation, teamId };
  const child = ctx.process.spawn({
    command: [
      process.execPath,
      "--no-env-file",
      "--no-install",
      import.meta.path,
      gatewayArgument,
      running.teamId,
      String(generation),
      ...(inboundAppId ? [inboundAppId] : []),
    ],
    env: { BUN_BE_BUN: "1" },
    envFromHost: [slackTokenVariable, ...(inboundAppId ? [slackAppTokenVariable] : [])],
    workspaceId: running.workspaceId,
    cwd: rootPath,
    // The supervisor stays active for the whole gateway lifetime. The host can
    // release its process if the backend crashes before its finally block runs.
    lifetime: "call",
  });
  const read = gatewayStream();
  let health: Health = "offline";

  const controller = new AbortController();
  const requestStop = () => {
    controller.abort();
    transport.close();
    reactionTransport.close();
    void child.kill().catch(() => undefined);
  };
  const working = gatewayStatus(address, (frame) => child.write(frame), controller.signal);
  const reactions = gatewayReactions(address, (frame) => child.write(frame), controller.signal);
  const transport = gatewayRequests(address, (frame) => child.write(frame), requestStop);
  // An agent command may overlap an ordinary reply. Keep the two receipts independent.
  const reactionTransport = gatewayRequests(address, (frame) => child.write(frame), requestStop);
  let timeout = setTimeout(requestStop, 25000);
  const renew = () => {
    clearTimeout(timeout);
    timeout = setTimeout(requestStop, 45000);
  };
  const live = {
    connection: running,
    workerId,
    transport,
    reactionTransport,
    working,
    reactions,
    renew,
    stop: requestStop,
  };
  ctx.signal.addEventListener("abort", requestStop, { once: true });
  const forward = async (payload: object) => {
    const result = await ctx.commands.execute(receive, {
      params: { request: { generation, account: teamId, appId: inboundAppId, ...payload } },
    });
    if (result.ok) return result.value;
  };
  const acceptFrame = async (frame: unknown) => {
    if (working.fallback(frame, reactions.add)) return;
    const warning = reactionWarning(address, frame);
    if (warning) {
      ctx.logger.warn(warning);
      return;
    }
    const status = readGatewayHealth(frame, address);
    if (status) {
      health = status;
      if (status === "verified" && !controller.signal.aborted) {
        gateways.set(ctx.projectId, live);
        renew();
      }
      return;
    }
    if (inboundAppId && frame && typeof frame === "object" && "kind" in frame && frame.kind === "checkReaction") {
      const recover = async () => {
        for (let attempt = 0; attempt < 10 && !controller.signal.aborted; attempt++) {
          const result = await forward({ reaction: frame }).catch(() => undefined);
          if (result) return result;
          await Bun.sleep(500);
        }
        throw new Error("Reaction recovery unavailable.");
      };
      void recover()
        .then((result) => {
          if (result?.remove) reactions.remove(result.remove);
        })
        .catch(() => ctx.logger.warn("Slack reaction recovery failed."));
      return;
    }
    const ingress = inboundAppId && readGatewayIngress(frame, address);
    if (!ingress || ingress.message.appId !== inboundAppId) {
      transport.receive(frame);
      reactionTransport.receive(frame);
      return;
    }
    // Slack retries unless the Channels inbox has durably accepted or refused this message.
    const result = await forward({ message: ingress.message }).catch(() => undefined);
    await child.write(
      encodeGatewayFrame({
        version: 1 as const,
        ...address,
        kind: "ingressReceipt",
        correlationId: ingress.correlationId,
        disposition: result?.disposition ?? "retry",
      }),
    );
  };
  if (ctx.signal.aborted) requestStop();
  try {
    await child.started;
    for await (const event of child.events()) {
      if (event.type !== "stdout") continue;
      for (const frame of read(event.data)) await acceptFrame(frame);
    }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    health = processFailureHealth(code);
  } finally {
    clearTimeout(timeout);
    if (gateways.get(ctx.projectId) === live) gateways.delete(ctx.projectId);
    controller.abort();
    transport.close();
    reactionTransport.close();
    ctx.signal.removeEventListener("abort", requestStop);
    await child.kill();
    await child.treeExited;
  }
  // Verified is a live state. Unexpected child exit cannot continue to show it.
  if (health === "verified") health = "offline";

  return { health };
};

const processFailureHealth = (code: unknown): Health => {
  if (typeof code !== "string") return "offline";
  if (code.startsWith("process_environment")) return "credential_unavailable";
  if (code === "process_target_unavailable" || code === "process_target_unsupported") return "workspace_unavailable";
  return "offline";
};
