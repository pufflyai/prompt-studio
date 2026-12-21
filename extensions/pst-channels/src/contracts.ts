import { contractRef, params } from "@pstdio/sdk/extensions";
import type { SlackStreamAction } from "./delivery";

const contract = contractRef.forExtension({ publisher: "pstdio", name: "channels" });
export const schema = { request: params.json<object, { required: true }>({ required: true }) };
export type Address = { account: string; conversation: string; thread?: string };
export type Description = { account: string; appId: string; features: string[]; workerId: string; health: string };
type WorkingEvent = {
  id: string;
  teamId: string;
  channelId: string;
  threadTs: string;
  messageTs: string;
  supervisor?: boolean;
  botUserId?: string;
};
export type ReplyFile = { name: string; data: string };
export type Operation =
  | { operation: "reaction"; action: "add" | "remove"; emoji: string; messageTs: string; working?: WorkingEvent }
  | {
      operation: "post";
      files?: ReplyFile[];
      text: string;
      independent?: boolean;
      deliveryId?: string;
      sourceRevision?: string;
    }
  | { operation: "audience" | "statusReady" }
  | { operation: "stream"; action: SlackStreamAction }
  | { operation: "file"; eventId: string; fileId: string; maxBytes?: number }
  | {
      operation: "startWorking" | "restoreOwner" | "stopWorking" | "clearReaction";
      event: WorkingEvent;
      posted?: boolean;
    };
export type DeliveryRequest = Operation & {
  id: string;
  generation: number;
  address: Address;
  botUserId?: string;
};
type Result =
  | boolean
  | "pending"
  | undefined
  | { kind: "retry" | "unavailable"; reason?: "missing_scope" }
  | { kind: "file"; name: string; size: number; mimeType: string | null; data?: string }
  | { kind: "delivered"; messageId: string; uploadTs?: string }
  | { kind: "rateLimited"; retryAfterMs: number }
  | { kind: "rejected" | "uncertain" | "accessDenied" | "authorizationPending" };
export const describe = contract<{ request: object }, Description>("provider.describe.v1", { schema });
export const deliver = contract<{ request: DeliveryRequest }, Result>("provider.deliver.v1", {
  schema: { request: params.json<DeliveryRequest, { required: true }>({ required: true }) },
});
