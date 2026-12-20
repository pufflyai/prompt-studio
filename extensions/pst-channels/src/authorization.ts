import type {
  CommandContext,
  ExtensionStorageApi,
  InvocationAuthority,
  InvocationSubject,
} from "@pstdio/sdk/extensions";
import type { Delivery } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { readBinding } from "./inbound-store";
import {
  type Connection,
  connectionDeliveryGeneration,
  type Destination,
  readConnection,
  readDestination,
  stageDelivery,
} from "./store";

export type GrantSubject = InvocationSubject;
export type VerifiedAuthority = Omit<InvocationAuthority, "subject"> & { subject: InvocationSubject };
type SendInput = {
  expectedRevision?: string;
  destination: string;
  key: string;
  text: string | (() => Promise<string>);
};

export const channelError = (code: string, message: string) => Object.assign(new Error(message), { code });
const denied = () => channelError("access_denied", "Use a saved Slack destination on the assigned device.");
const aliasPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const receiptKey = /^[-_.:a-zA-Z0-9]{1,128}$/;

export const supportsTaskAuthority = (ctx: CommandContext) => ctx.invocation.authority?.version === 1;

export const requireTaskAuthority = (ctx: CommandContext) => {
  const authority = ctx.invocation.authority;
  if (authority?.version !== 1) {
    throw channelError("capability_unavailable", "This host does not provide verified Slack task authorization.");
  }
  if (
    !authority.subject ||
    authority.projectId !== ctx.projectId ||
    (authority.subject.kind !== "human" && authority.subject.deviceId !== authority.deviceId)
  )
    throw denied();
  return { ...authority, subject: authority.subject };
};

export const ownerPrincipal = (authority: VerifiedAuthority) => {
  if (authority.subject.kind !== "human") throw denied();
  return authority.subject.principalId;
};

const subjectKey = (subject: GrantSubject) => {
  if (subject.kind === "human") return [subject.kind, subject.principalId];
  if (subject.kind === "session-request") return [subject.kind, subject.sessionId, subject.requestId];
  return [subject.kind, subject.commandRef, subject.runId];
};

const digest = (fields: unknown[]) => Bun.CryptoHasher.hash("sha256", JSON.stringify(fields), "hex");

// Keep the existing journal fields for compatibility. The saved destination
// revision fences a queued post if its alias is changed, even if changed back.
const deliveryScope = (projectId: string, deviceId: string, subject: GrantSubject) =>
  digest([projectId, deviceId, subjectKey(subject)]);

// Legacy aliases could be created by tasks, including during an unsuccessful
// source save. Only an explicit owner save makes a destination independent.
export async function destinationSource(
  storage: ExtensionStorageApi,
  connection: Connection,
  destination: Destination,
  subject: GrantSubject,
) {
  const { value, record } = await readBinding(storage, destination.channelId);
  // Reserve the Slack audience across all aliases, including during a Supervisor handover.
  // Routine alerts and replies use their own verified paths.
  const retiring = value?.pendingRetirement;
  if (
    subject.kind !== "human" &&
    ((value?.teamId === destination.teamId &&
      value.agentTarget &&
      (value.enabled || retiring?.enableAfterRetirement)) ||
      (retiring?.previous.teamId === destination.teamId && retiring.previous.agentTarget))
  )
    return {
      error: "This Slack channel is reserved for Supervisor. Use the routine report or reply in the active thread.",
    };
  if (destination.fromSource === false) return { revision: undefined, replySourceRevision: record.revision };
  if (
    !value?.enabled ||
    value.appId !== connection.inboundAppId ||
    value.teamId !== connection.teamId ||
    value.workspaceId !== connection.workspaceId
  )
    return { error: "Save the Slack source or use Change Slack destination to confirm this channel." };
  return { revision: record.revision };
}

export const admitAuthorizedDelivery = async (
  storage: ExtensionStorageApi,
  authority: VerifiedAuthority,
  input: SendInput,
) => {
  if (!aliasPattern.test(input.destination) || !receiptKey.test(input.key))
    throw channelError("invalid_delivery", "Use a saved destination alias and a delivery key of up to 128 characters.");
  const { projectId, deviceId, subject } = authority;
  const { record, value: destination } = await readDestination(storage, input.destination);
  const { value: connection } = await readConnection(storage, destination?.teamId);
  if (
    !connection?.desired ||
    !connection.runId ||
    connection.deviceId !== deviceId ||
    (subject.kind !== "human" && subject.deviceId !== deviceId) ||
    (input.expectedRevision !== undefined && input.expectedRevision !== record.revision) ||
    !destination ||
    destination.teamId !== connection.teamId ||
    destination.alias !== input.destination
  )
    throw denied();

  const checkSource = async () => {
    const source = await destinationSource(storage, connection, destination, subject);
    if (source.error) throw channelError("access_denied", source.error);
    return source;
  };
  const initial = await checkSource();
  const text = typeof input.text === "string" ? input.text : await input.text();
  if (!text.trim() || text.length > maxSlackMessageLength)
    throw channelError("invalid_delivery", "Enter a Slack message with at most 3,000 characters.");
  const source = typeof input.text === "string" ? initial : await checkSource();
  if (source.revision !== initial.revision) throw denied();
  const { revision: sourceRevision, replySourceRevision } = source;
  const scope = deliveryScope(projectId, deviceId, subject);
  const id = `send-${digest([scope, input.destination, input.key])}`;
  return stageDelivery(
    storage,
    {
      id,
      revision: 1,
      destination: input.destination,
      target: {
        teamId: destination.teamId,
        channelId: destination.channelId,
        generation: connectionDeliveryGeneration(connection),
      },
      grantId: scope,
      grantRevision: record.revision,
      ...(sourceRevision ? { sourceRevision } : { replySourceRevision }),
      grantSubject: subject,
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: Date.now(),
    },
    text,
  );
};

export const deliveryAllowed = async (
  storage: ExtensionStorageApi,
  delivery: Delivery,
  projectId: string,
  deviceId: string,
) => {
  if (
    !delivery.id.startsWith("send-") ||
    !delivery.grantSubject ||
    delivery.grantId !== deliveryScope(projectId, deviceId, delivery.grantSubject)
  )
    return false;
  const { record, value } = await readDestination(storage, delivery.destination);
  const { value: connection } = await readConnection(storage, delivery.target.teamId);
  if (!connection || !value) return false;
  const source = await destinationSource(storage, connection, value, delivery.grantSubject);
  return (
    !source.error &&
    source.revision === delivery.sourceRevision &&
    record.revision === delivery.grantRevision &&
    value.teamId === delivery.target.teamId &&
    value.channelId === delivery.target.channelId
  );
};

export const requireDeliverySubject = async (
  storage: ExtensionStorageApi,
  delivery: Delivery | undefined,
  authority: VerifiedAuthority,
) => {
  const { projectId, deviceId, subject } = authority;
  if (
    delivery?.grantId !== deliveryScope(projectId, deviceId, subject) ||
    !(await deliveryAllowed(storage, delivery, projectId, deviceId))
  )
    throw denied();
};
