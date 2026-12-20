import { type CommandContext, sessionBrowser } from "@pstdio/sdk/extensions";
import { preference, savePreference } from "./cloud-records";
import type { ControllerMachine } from "./machines";

const relayHarness = "pstdio.harness-codex.harness.codex";

export function machineRelayTarget(metadata: ControllerMachine["metadata"]) {
  const deviceId = metadata["pstdio.device_id"];
  const workspaceId = metadata["pstdio.workspace_id"];
  if (deviceId && workspaceId) return { deviceId, workspaceId };
}

export async function connectRelaySession(ctx: CommandContext, instanceId: string, machine: ControllerMachine) {
  const target = machineRelayTarget(machine.metadata);
  if (!target)
    throw new Error(
      "Connect this machine to the Prompt Studio relay and set pstdio.device_id and pstdio.workspace_id in its metadata.",
    );

  const device = (await ctx.account.devices()).find((device) => device.id === target.deviceId);
  if (!device || device.current) throw new Error("Choose the machine’s remote Prompt Studio device.");
  if (!device.online)
    throw new Error("The machine’s Prompt Studio device is offline. Start its relay connection and try again.");

  const key = `machine-session:${instanceId}:${machine.id}`;
  const sessionId = await preference<string>(ctx.storage, key);
  const existing = sessionId ? await ctx.sessions.get(sessionId) : null;
  if (existing?.agent === relayHarness) return existing;

  const session = await ctx.sessions.create({
    title: `PocketCoder: ${machine.external_id}`,
    ...target,
    harness: { harnessId: relayHarness },
  });
  await savePreference(ctx.storage, key, session.id);
  return session;
}

export const machineSessionTarget = (projectId: string, session: { id: string; title: string }) => ({
  kind: "panel" as const,
  panel: sessionBrowser.panels.conversation,
  open: "pin" as const,
  resource: { type: "session", extensionId: "pstdio", projectId, id: session.id, label: session.title },
});
