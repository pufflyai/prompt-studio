import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, JsonObject, RecordEdit, RecordPosition } from "@pstdio/sdk/extensions";
import { REVIEW_OUTCOMES_COLLECTION, REVIEW_REQUESTS_COLLECTION, withReviews } from "./review-query-indexes";

export { REVIEW_OUTCOMES_COLLECTION, REVIEW_REQUESTS_COLLECTION } from "./review-query-indexes";

import type {
  ReviewOutcome,
  ReviewRequest,
  ReviewRequestView,
  StoredReviewOutcome,
  StoredReviewRequest,
  TicketReviewRequests,
} from "./review-request-types";
import { parseStoredOutcome, parseStoredRequest } from "./review-request-validation";

const reviews = <T extends StoredReviewRequest | StoredReviewOutcome>(
  { records }: ExtensionStorageApi,
  kind: string,
) => {
  const address = (key: string) => projectCollectionItemId(records.projectId, kind, key);
  const read = async (key: string) => {
    const row = await records.get(address(key));
    return row && { value: row.value.value as unknown as T, observed: row.at };
  };
  const write = async (key: string, value: T, observed?: RecordPosition) => {
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: !!observed,
      observed,
      edits: [{ kind, id: address(key), replace: { value: JSON.parse(JSON.stringify(value)) as JsonObject } }],
    });
    return result.state !== "refused";
  };
  return {
    read,
    get: async (key: string) => (await read(key))?.value,
    put: async (key: string, value: T) => {
      if (!(await write(key, value))) throw new Error("Review save refused");
    },
    update: async (key: string, value: T) => {
      const current = await read(key);
      if (!current || !(await write(key, value, current.observed))) throw new Error("Review has changed");
    },
    updateIfUnchanged: (key: string, observed: RecordPosition, value: T) => write(key, value, observed),
    createIfAbsent: async (key: string, value: T) => {
      const id = address(key);
      const page = await records.query({ kind, where: { id }, limit: 1 });
      if (page.rows.length || (await records.deletion(id))) return false;
      return write(key, value, page.at);
    },
    delete: async (key: string) => {
      const id = address(key);
      const row = await records.get(id);
      if (!row) return;
      const saved = await records.commit({ operationId: records.ids.create(), edits: [{ id, kind, delete: true }] });
      if (saved.state === "refused") throw new Error("Review deletion refused");
    },
  };
};
export const reviewRequestsCollection = (storage: ExtensionStorageApi) =>
  reviews<StoredReviewRequest>(storage, REVIEW_REQUESTS_COLLECTION);
export const reviewOutcomesCollection = (storage: ExtensionStorageApi) =>
  reviews<StoredReviewOutcome>(storage, REVIEW_OUTCOMES_COLLECTION);

const answerText = (request: ReviewRequest, questionId: string, value: string | string[]) => {
  const question =
    request.request.kind === "decision" ? request.request.questions.find(({ id }) => id === questionId) : undefined;
  const options = question && question.input.kind !== "text" ? question.input.options : [];
  const answer = (Array.isArray(value) ? value : [value])
    .map((id) => options.find((option) => option.id === id)?.label ?? id)
    .join(", ");
  return `${question?.label ?? questionId}: ${answer}`;
};

const describeOutcome = (request: ReviewRequest, outcome: ReviewOutcome | null) => {
  if (!outcome) return null;
  if (outcome.kind === "cancelled") return `Cancelled: ${outcome.reason}`;
  if (request.request.kind === "task" || "confirmed" in outcome.response) return "Completion confirmed";
  const { answers } = outcome.response;
  return request.request.questions
    .flatMap(({ id }) => (answers[id] === undefined ? [] : [answerText(request, id, answers[id])]))
    .join("\n");
};

const toView = (request: ReviewRequest, outcome: ReviewOutcome | null): ReviewRequestView => ({
  ...request,
  state: outcome?.kind ?? "open",
  outcome,
  outcomeText: describeOutcome(request, outcome),
});

export const readReviewRequest = async (storage: ExtensionStorageApi, requestId: string) => {
  const stored = await reviewRequestsCollection(storage).get(requestId);
  if (stored === undefined) return null;
  const request = parseStoredRequest(stored);
  const outcome = await reviewOutcomesCollection(storage).get(requestId);
  return toView(request, outcome === undefined ? null : parseStoredOutcome(request, outcome));
};

/** Read one request window. Overview rows use aggregate counts instead of these bodies. */
export const readReviewRequestPage = async (
  storage: ExtensionStorageApi,
  ticketId: string,
  offset = 0,
  limit = 25,
  openOnly = false,
) =>
  withReviews(storage, openOnly ? "open" : "page", { ticketIds: [ticketId] }, async (models, selection, at) => {
    const [total, page] = await Promise.all([
      models.summarize({ selection, summary: "total" }),
      models.project({ selection, offset, limit }),
    ]);
    const result: TicketReviewRequests = { requests: [], errors: [] };
    for (let index = 0; index < page.rows.length; index += 100) {
      const values = await storage.records.getMany(page.rows.slice(index, index + 100).map((row) => row.id));
      for (const row of values) {
        if (!row) continue;
        const stored = row.value.value as unknown as ReviewRequest;
        try {
          const request = parseStoredRequest(stored);
          const outcome = await reviewOutcomesCollection(storage).get(request.id);
          result.requests.push(toView(request, outcome === undefined ? null : parseStoredOutcome(request, outcome)));
        } catch (reason) {
          result.errors.push(`Request ${String(stored?.id ?? row.id)}: ${String(reason)}`);
        }
      }
    }
    await models.validate({ at });
    return { ...result, total: total.count, hasNext: !!page.after, offset };
  });

// Pending input comes from every open request; answers to other requests never hide it.
export const hasPendingInput = (group: TicketReviewRequests) =>
  group.errors.length > 0 || group.requests.some((request) => request.state === "open");

export const deleteTicketReviewRequests = async (storage: ExtensionStorageApi, ticketId: string) => {
  const { records } = storage;
  for (;;) {
    const page = await withReviews(storage, "page", { ticketIds: [ticketId] }, (models, selection) =>
      models.project({ selection, limit: 100 }),
    );
    if (!page.rows.length) return;
    const edits: RecordEdit[] = page.rows.map((row) => ({
      id: row.id,
      kind: REVIEW_REQUESTS_COLLECTION,
      delete: true,
    }));
    const outcomes = await records.getMany(
      page.rows.flatMap(({ fields }) =>
        typeof fields.key === "string"
          ? [projectCollectionItemId(records.projectId, REVIEW_OUTCOMES_COLLECTION, fields.key)]
          : [],
      ),
    );
    for (const row of outcomes) if (row) edits.push({ kind: row.kind, id: row.id, delete: true });
    const saved = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      observed: page.observed,
      edits,
    });
    if (saved.state === "refused") throw new Error("Reviews changed during ticket cleanup");
  }
};
