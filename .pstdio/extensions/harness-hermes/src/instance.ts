import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { defineCommand, type ExtensionContextBase, eventRef, params } from "@pstdio/sdk/extensions";
import { cloudTransport, cloudWorkspace, deployCloud, stopCloud } from "./cloud";
import { projectServer } from "./local-server";
import { connectionTransport, httpTransport, localGateway } from "./remote";

export const targets = [
  { label: "Local Hermes", value: "local" },
  { label: "Remote Hermes", value: "server" },
  { label: "Prompt Studio Cloud", value: "cloud" },
] as const;
export type HermesTarget = (typeof targets)[number]["value"];

export function parseTarget(value: unknown): HermesTarget {
  if (value === undefined || value === "local") return "local";
  if (value === "server" || value === "cloud") return value;
  throw new Error("Choose Local Hermes, Remote Hermes, or Prompt Studio Cloud.");
}

// Command workers and harness providers run on the same host but have different SDK contexts.
function selectionPath(projectId: string) {
  return join(
    process.env.PSTDIO_HOME || join(homedir(), ".pstdio"),
    "harness-hermes",
    encodeURIComponent(projectId),
    "instance",
  );
}
export async function projectTarget(ctx: { projectId?: string }): Promise<HermesTarget> {
  if (!ctx.projectId) return "local";
  try {
    return parseTarget(await readFile(selectionPath(ctx.projectId), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "local";
    throw error;
  }
}
async function selectTarget(projectId: string, target: HermesTarget) {
  const path = selectionPath(projectId);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${crypto.randomUUID()}`;
  await writeFile(tmp, target, { mode: 0o600 });
  await rename(tmp, path);
}

export async function instanceTransport(ctx: ExtensionContextBase, target: HermesTarget) {
  if (target === "cloud") return cloudTransport(ctx);
  if (target === "server") return connectionTransport(ctx.connections);
  const configured = await configuredLocal(ctx.connections);
  if (configured) return configured;
  const server = await projectServer(ctx);
  return httpTransport(server.baseUrl, server.apiKey);
}

/** Host-profile controls only apply when the project uses its automatically managed Hermes. */
export async function usesLocalProfile(ctx: ExtensionContextBase, target?: HermesTarget) {
  if ((target ?? (await projectTarget(ctx))) !== "local") return false;
  try {
    await ctx.connections.request(localGateway.id, { method: "GET", path: "/v1/models", timeoutMs: 1500 });
    return false;
  } catch (error) {
    return String(error).includes("Connection is not configured:");
  }
}

export async function configuredLocal(connections: ExtensionContextBase["connections"]) {
  const local = connectionTransport(connections, localGateway.id);
  try {
    const result = await local.request("/v1/models", { method: "GET" });
    if (result.status !== 200) throw new Error(`The local Hermes gateway returned HTTP ${result.status}.`);
    return local;
  } catch (error) {
    if (String(error).includes("Connection is not configured:")) return undefined;
    throw error;
  }
}

export async function connectInstance(ctx: ExtensionContextBase, target: HermesTarget, signal?: AbortSignal) {
  const transport = await instanceTransport(ctx, target);
  const response = await transport.request("/v1/models", { method: "GET", signal });
  if (response.status !== 200) throw new Error(`Hermes rejected the connection (HTTP ${response.status}).`);
  await selectTarget(ctx.projectId, target);
  await ctx.events.emit(eventRef({ extensionId: ctx.extensionId, id: "changed" }), {});
  return { connected: true, target };
}

export const instanceCommands = {
  "instance.connect": defineCommand({
    id: "instance.connect",
    title: "Connect Supervisor to Hermes",
    cli: true,
    mutating: true,
    params: { target: params.select({ required: true, options: [...targets] }) },
    async run(ctx, input) {
      const target = parseTarget(input.target);
      return connectInstance(ctx, target, ctx.signal);
    },
  }),
  "cloud.deploy": defineCommand({
    id: "cloud.deploy",
    title: "Deploy Hermes in Prompt Studio Cloud",
    cli: true,
    mutating: true,
    params: { version: params.text({ label: "Hermes template version (defaults to active)" }) },
    async run(ctx, { version }) {
      const machine = await deployCloud(ctx, version, ctx.signal);
      return { workspaceId: machine.id, state: machine.state };
    },
  }),
  "cloud.status": defineCommand({
    id: "cloud.status",
    title: "Check cloud Hermes",
    cli: true,
    async run(ctx) {
      const machine = await cloudWorkspace(ctx, ctx.signal, true);
      return machine
        ? {
            workspaceId: machine.id,
            state: machine.state === "canceled" ? "stopped" : machine.state,
            reason: machine.reason_code,
            expiresAt: machine.deadline_at,
          }
        : { state: "stopped" };
    },
  }),
  "cloud.stop": defineCommand({
    id: "cloud.stop",
    title: "Stop cloud Hermes",
    cli: true,
    mutating: true,
    async run(ctx) {
      const result = await stopCloud(ctx, ctx.signal);
      return { state: result.state };
    },
  }),
};
