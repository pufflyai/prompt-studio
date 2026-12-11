import { fileURLToPath } from "node:url";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { gatewayFrameReader, slackTokenVariable } from "./gateway-protocol";
import type { Connection, Health } from "./store";

export const runGateway = async (
  ctx: CommandContext,
  running: Connection,
  rootPath: string,
  reportHealth: (health: Health) => Promise<Connection | undefined>,
) => {
  const { generation } = running;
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
  const checkFrame = gatewayFrameReader(running.teamId, generation);
  let health: Health = "offline";
  const requestStop = () => {
    void child.kill().catch(() => undefined);
  };
  ctx.signal.addEventListener("abort", requestStop, { once: true });
  const timeout = setTimeout(requestStop, 15_000);
  if (ctx.signal.aborted) requestStop();
  try {
    await child.started;
    for await (const event of child.events()) {
      if (event.type !== "stdout") continue;
      const frame = checkFrame(event.data);
      if (!frame) continue;
      clearTimeout(timeout);
      health = frame.health;
      const saved = await reportHealth(health);
      if (!saved) break;
    }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : "";
    health = processFailureHealth(code);
  } finally {
    clearTimeout(timeout);
    ctx.signal.removeEventListener("abort", requestStop);
    await child.kill();
    await child.treeExited;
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
