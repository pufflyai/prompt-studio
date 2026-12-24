import type { CommandContext } from "@pstdio/sdk/extensions";
import type { Inbound } from "./inbound-store";
import { save, schemaValue, stageDeliveryPayload } from "./store";

type Storage = CommandContext["storage"];
type Decision = { schema: 1; digest?: string; size?: number; diagnostic?: string };

const digestOf = (value: string) => Bun.CryptoHasher.hash("sha256", value, "hex");

// The answer a Supervisor request ends with, decided once so every retry sends the same text. The
// text lives in file storage. The request's final status removes the record and its file.
const decisionId = (storage: Storage, event: Pick<Inbound, "conversationId">, requestId: string) =>
  storage.records.id(`reply-answer/${digestOf(JSON.stringify([event.conversationId, requestId]))}`);

/**
 * The decided answer: its text, an empty text when the request ended without one, or undefined
 * before a decision.
 */
export const readAnswerDecision = async (storage: Storage, event: Inbound, requestId: string) => {
  const record = await storage.records.read(decisionId(storage, event, requestId));
  const value = schemaValue<Decision>(record);
  if (!value) return { record, decided: undefined };
  if (!value.digest) return { record, decided: { answer: "", diagnostic: value.diagnostic } };
  if (!record.asset) throw new Error("The decided Slack answer is unavailable.");
  const answer = await new Response(await storage.assets.read(record.asset)).text();
  if (digestOf(answer) !== value.digest) throw new Error("The decided Slack answer changed.");
  return { record, decided: { answer, diagnostic: undefined } };
};

/** Saves the decision unless one exists. False when another attempt decided first. */
export const saveAnswerDecision = async (
  storage: Storage,
  record: Awaited<ReturnType<Storage["records"]["read"]>>,
  answer: string,
  diagnostic?: string,
) => {
  if (!answer) return save(storage, record, { schema: 1, ...(diagnostic ? { diagnostic } : {}) });
  const asset = await stageDeliveryPayload(storage, answer);
  return save(storage, record, { schema: 1, digest: digestOf(answer), size: answer.length }, asset);
};

/** The edit that removes the decision once the request has its final status. */
export const forgetAnswerDecision = async (storage: Storage, event: Inbound) => {
  if (!event.requestId) return [];
  const record = await storage.records.read(decisionId(storage, event, event.requestId));
  if (!record.exists || record.deleted) return [];
  return [{ recordId: record.recordId, expectedRevision: record.revision, deleted: true as const, asset: null }];
};
