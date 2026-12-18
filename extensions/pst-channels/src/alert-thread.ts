import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { Binding } from "./inbound-store";
import type { SlackMessage } from "./slack-ingress";
import { readDelivery } from "./store";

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

export async function alertOccurrence(storage: ExtensionStorageApi, binding: Binding, message: SlackMessage) {
  if (message.messageTs === message.threadTs) return;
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
