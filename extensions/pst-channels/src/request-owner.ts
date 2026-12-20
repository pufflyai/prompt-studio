import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { type Inbound, maxPending, pendingInbound, readInbound } from "./inbound-store";

/**
 * The earlier message in the thread that started the request this message joined. A message sent
 * while the agent works is delivered into its running request instead of a new one. The owner is
 * found at admission, in any state because recovery can run after it answered, and then kept on
 * the message while the request matches.
 */
export const requestOwner = async (storage: ExtensionStorageApi, event: Inbound, requestId: string) => {
  if (event.joinedId) {
    // The agent can refuse live input after admission. The host then queues it as its own request,
    // and this message must post that request's answer.
    const { value: owner } = await readInbound(storage, event.joinedId);
    return owner?.requestId === requestId ? event.joinedId : undefined;
  }
  if (event.status !== "submitting") return;
  const { value } = await ownerOf(storage, requestId, { conversationId: event.conversationId, before: event });
  return value?.id;
};

/** The one message that owns a request: the first message correlated with it that did not join it. */
export const ownerOf = async (
  storage: ExtensionStorageApi,
  requestId: string,
  scope: { conversationId?: string; sessionId?: string; before?: Pick<Inbound, "id" | "createdAt"> },
) => {
  const { records } = await storage.records.query({
    index: "slack-inbox",
    where: {
      all: [
        { field: "requestId", op: "eq", value: requestId },
        ...(scope.conversationId ? [{ field: "conversationId", op: "eq" as const, value: scope.conversationId }] : []),
        ...(scope.sessionId ? [{ field: "sessionId", op: "eq" as const, value: scope.sessionId }] : []),
        ...(scope.before ? [{ field: "createdAt", op: "lte" as const, value: scope.before.createdAt }] : []),
      ],
    },
    fields: ["id"],
    limit: maxPending,
  });
  const owners: Awaited<ReturnType<typeof readInbound>>[] = [];
  for (const { fields } of records) {
    if (typeof fields.id !== "string" || fields.id === scope.before?.id) continue;
    const read = await readInbound(storage, fields.id);
    if (read.value && !read.value.joinedId) owners.push(read);
  }
  // Two owners would mean two messages started the same request; trust neither.
  return owners.length === 1 ? owners[0]! : { record: null, value: undefined };
};

/** Let the host compare the request under its steering lock, including when a local turn took over. */
export async function steering(storage: ExtensionStorageApi, event: Inbound) {
  const page = await pendingInbound(storage, maxPending, event.conversationId);
  for (const { fields } of page.records) {
    if (typeof fields.id !== "string" || fields.id === event.id) continue;
    const { value } = await readInbound(storage, fields.id);
    if (value?.status === "submitted" && value.generation === event.generation && value.requestId && !value.joinedId)
      return { steerIfRequestId: value.requestId };
  }
  return {};
}
