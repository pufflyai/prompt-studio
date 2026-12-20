import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { Binding } from "./inbound-store";
import type { SlackMessage } from "./slack-ingress";
import { connectionDeliveryGeneration, readConnection, readDelivery } from "./store";

// A saved alert can only start a conversation through the same Supervisor source.
export function alertSource(binding: Binding) {
  const { appId, teamId, channelId, generation, agentTarget } = binding;
  if (!binding.enabled || !agentTarget) return;
  return Bun.CryptoHasher.hash(
    "sha256",
    JSON.stringify([appId, teamId, channelId, generation, agentTarget.agentId, agentTarget.revision]),
    "hex",
  );
}

async function alertOccurrence(storage: ExtensionStorageApi, binding: Binding, message: SlackMessage) {
  const source = alertSource(binding);
  if (!source) return;
  const { records } = await storage.records.query({
    index: "deliveries",
    where: {
      all: [
        { field: "receipt", op: "eq", value: message.threadTs },
        { field: "alertSource", op: "eq", value: source },
        { field: "status", op: "eq", value: "delivered" },
      ],
    },
    fields: ["id"],
    limit: 2,
  });
  const id = records[0]?.fields.id;
  if (records.length !== 1 || typeof id !== "string") return;
  if (/^alert-[a-f0-9]{64}$/.test(id)) return { alertOccurrenceId: id.slice(6) };
  const delivery = (await readDelivery(storage, id)).value;
  if (delivery?.post?.occurrenceId && delivery.target.channelId === binding.channelId)
    return { alertOccurrenceId: delivery.post.occurrenceId, alertDeliveryId: id };
}

// A source generation changes on every rebind. An earlier accepted message proves that
// the current generation already existed when a pre-upgrade independent send was staged.
async function legacySourceMatches(storage: ExtensionStorageApi, binding: Binding, createdAt: number) {
  if (binding.agentTarget?.agentId !== "project-agent" || binding.agentTarget.revision.startsWith("source:"))
    return false;
  const { records } = await storage.records.query({
    index: "slack-inbox",
    where: {
      all: [
        { field: "channelId", op: "eq", value: binding.channelId },
        { field: "generation", op: "eq", value: binding.generation },
        { field: "createdAt", op: "lt", value: createdAt },
      ],
    },
    fields: ["id"],
    limit: 1,
  });
  return records.length === 1;
}

// Ordinary sends have no routine occurrence. Only a confirmed root on this connection can start a request.
async function sentRoot(storage: ExtensionStorageApi, binding: Binding, revision: string, message: SlackMessage) {
  if (!binding.agentTarget) return;
  const { records } = await storage.records.query({
    index: "deliveries",
    where: {
      all: [
        { field: "receipt", op: "eq", value: message.threadTs },
        { field: "targetTeam", op: "eq", value: binding.teamId },
        { field: "targetChannel", op: "eq", value: binding.channelId },
        { field: "status", op: "eq", value: "delivered" },
      ],
    },
    fields: ["id"],
    limit: 2,
  });
  const id = records[0]?.fields.id;
  if (records.length !== 1 || typeof id !== "string" || !/^(send|post)-[a-f0-9]{64}$/.test(id)) return;
  const { value: delivery } = await readDelivery(storage, id);
  if (!delivery || delivery.status !== "delivered" || delivery.receipt !== message.threadTs) return;
  const { target, post } = delivery;
  if (
    id.startsWith("post-") &&
    (post?.agentId !== binding.agentTarget.agentId ||
      post.source !== binding.channelId ||
      post.inboundId ||
      post.occurrenceId ||
      delivery.sourceRevision !== revision)
  )
    return;
  if (target.threadTs || target.teamId !== binding.teamId || target.channelId !== binding.channelId) return;
  const expected = delivery.sourceRevision ?? delivery.replySourceRevision;
  if (
    expected !== undefined ? expected !== revision : !(await legacySourceMatches(storage, binding, delivery.createdAt))
  )
    return;
  const { value: connection } = await readConnection(storage, binding.teamId);
  if (
    connection?.desired &&
    connection.teamId === binding.teamId &&
    connection.inboundAppId === binding.appId &&
    connection.workspaceId === binding.workspaceId &&
    connectionDeliveryGeneration(connection) === target.generation
  )
    return id;
}

export async function outboundRoot(
  storage: ExtensionStorageApi,
  binding: Binding,
  revision: string,
  message: SlackMessage,
) {
  if (!binding.agentTarget || message.messageTs === message.threadTs) return;
  const alertOccurrenceId = await alertOccurrence(storage, binding, message);
  if (alertOccurrenceId) return alertOccurrenceId;
  const sentRootId = await sentRoot(storage, binding, revision, message);
  if (sentRootId) return { sentRootId };
}
