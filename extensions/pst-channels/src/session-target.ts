import type { ExtensionContextBase, ExtensionSession } from "@pstdio/sdk/extensions";
import { channelError } from "./authorization";
import type { Connection } from "./store";

export const canReceive = (session: ExtensionSession, local: Pick<Connection, "workspaceId" | "deviceId">) =>
  !session.archived &&
  session.workspaceId === local.workspaceId &&
  !!session.agent &&
  (!session.device || session.device.id === local.deviceId);

export const requireSession = async (
  ctx: ExtensionContextBase,
  local: Pick<Connection, "workspaceId" | "deviceId">,
  id: string,
) => {
  const session = await ctx.sessions.get(id);
  if (!session || session.id !== id || !canReceive(session, local))
    throw channelError("target_unavailable", "Choose an active session in this project folder on this device.");
  return session;
};
