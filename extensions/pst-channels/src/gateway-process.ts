import { fileURLToPath } from "node:url";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { supportsTaskAuthority } from "./authorization";
import { gatewayStream, readGatewayHealth, slackTokenVariable } from "./gateway-protocol";
import { gatewayRequests } from "./gateway-transport";
import { outboundWorker } from "./outbound";
import type { Connection, Health } from "./store";

export const runGateway = async (
  ctx: CommandContext,
  running: Connection,
  rootPath: string,
  reportHealth: (health: Health) => Promise<Connection | undefined>,
) => {
  const { generation, teamId } = running;
  const child = ctx.process.spawn({
    command: [
      process.execPath,
      "--no-env-file",
      "--no-install",
      fileURLToPath(new URL("./gateway.ts", import.meta.url)),
      running.teamId,
      String(generation),
    ],
    env: { BUN_BE_BUN: "1" },
    envFromHost: [slackTokenVariable],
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
  const transport = gatewayRequests({ generation, teamId }, (frame) => child.write(frame), requestStop);
  ctx.signal.addEventListener("abort", requestStop, { once: true });
  const timeout = setTimeout(requestStop, 15_000);
  const acceptFrame = async (frame: unknown) => {
    const status = readGatewayHealth(frame, running);
    if (!status) {
      transport.receive(frame);
      return;
    }
    clearTimeout(timeout);
    health = status;
    const saved = await reportHealth(health);
    if (!saved) requestStop();
    else if (status === "verified" && !worker && supportsTaskAuthority(ctx)) {
      worker = outboundWorker(ctx, running, transport, controller.signal).then(requestStop, requestStop);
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
