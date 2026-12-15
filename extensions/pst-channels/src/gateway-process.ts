import type { CommandContext } from "@pstdio/sdk/extensions";
import { supportsTaskAuthority } from "./authorization";
import { readGatewayIngress } from "./gateway-ingress";
import { encodeGatewayFrame, gatewayStream, readGatewayHealth, slackTokenVariable } from "./gateway-protocol";
import { gatewayReactions, reactionWarning, recoverReaction } from "./gateway-reactions";
import { gatewayRequests } from "./gateway-transport";
import { acceptInbound } from "./inbound-store";
import { outboundWorker, ownsGateway } from "./outbound";
import { authorizeReaction } from "./reaction-permission";
import { slackAppTokenVariable } from "./slack-ingress";
import { type Connection, type Health, readConnection } from "./store";

const gatewayArgument = "--channels-gateway";

// Start the prepared module itself so the child uses the same bundled dependencies as the extension.
if (Bun.main === import.meta.path && process.argv[2] === gatewayArgument) {
  const { runGatewayProgram } = await import("./gateway");
  process.exitCode = await runGatewayProgram(process.argv.slice(3));
}

export const runGateway = async (
  ctx: CommandContext,
  running: Connection,
  rootPath: string,
  reportHealth: (health: Health) => Promise<Connection | undefined>,
) => {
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
  let worker: Promise<void> | undefined;
  const controller = new AbortController();
  const requestStop = () => {
    controller.abort();
    transport.close();
    void child.kill().catch(() => undefined);
  };
  const reactions = gatewayReactions(address, (frame) => child.write(frame));
  const activeGateway = async () =>
    ownsGateway((await readConnection(ctx.storage)).value, running) &&
    (await ctx.account.projectSyncStatus()).state === "local" &&
    !controller.signal.aborted;
  const transport = gatewayRequests(address, (frame) => child.write(frame), requestStop);
  ctx.signal.addEventListener("abort", requestStop, { once: true });
  const timeout = setTimeout(requestStop, inboundAppId ? 25_000 : 15_000);
  const handleReaction = (frame: unknown) => {
    if (inboundAppId && frame && typeof frame === "object" && "kind" in frame && frame.kind === "authorizeReaction") {
      void authorizeReaction(ctx.storage, address, frame, activeGateway)
        .then((permission) => permission && child.write(permission))
        .catch(() => ctx.logger.warn("Slack reaction authorization failed."));
      return true;
    }
    if (inboundAppId && frame && typeof frame === "object" && "kind" in frame && frame.kind === "checkReaction") {
      void recoverReaction(ctx.storage, address, inboundAppId, frame, reactions.remove).catch(() =>
        ctx.logger.warn("Slack reaction recovery failed."),
      );
      return true;
    }
    const warning = reactionWarning(address, frame);
    if (warning) ctx.logger.warn(warning);
    return !!warning;
  };
  const acceptFrame = async (frame: unknown) => {
    if (handleReaction(frame)) return;
    const status = readGatewayHealth(frame, running);
    if (!status) {
      const ingress = inboundAppId && readGatewayIngress(frame, address);
      if (ingress && ingress.message.appId === inboundAppId) {
        const disposition = (await activeGateway())
          ? await acceptInbound(
              ctx.storage,
              ingress.message,
              (event) => worker && reactions.accept(ctx.storage, event, activeGateway),
            ).catch(() => "retry" as const)
          : "retry";
        const reply = {
          version: 1 as const,
          ...address,
          kind: "ingressReceipt",
          correlationId: ingress.correlationId,
          disposition,
        };
        await child.write(encodeGatewayFrame(reply));
      } else {
        transport.receive(frame);
      }
      return;
    }
    clearTimeout(timeout);
    health = status;
    const saved = await reportHealth(health);
    if (!saved) requestStop();
    else if (status === "verified" && !worker && supportsTaskAuthority(ctx)) {
      worker = outboundWorker(
        { ...ctx, addReaction: reactions.add, clearReaction: reactions.remove },
        running,
        transport,
        controller.signal,
      ).then(requestStop, requestStop);
    }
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
    controller.abort();
    transport.close();
    ctx.signal.removeEventListener("abort", requestStop);
    await child.kill();
    await child.treeExited;
    await worker;
  }
  // Verified is a live state. Unexpected child exit cannot continue to show it.
  if (health === "verified") health = "offline";
  if (!ctx.signal.aborted) {
    await reportHealth(health);
  }
  return { health };
};

const processFailureHealth = (code: unknown): Health => {
  if (typeof code !== "string") return "offline";
  if (code.startsWith("process_environment")) return "credential_unavailable";
  if (code === "process_target_unavailable" || code === "process_target_unsupported") return "workspace_unavailable";
  return "offline";
};
