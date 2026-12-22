import type { createWebviewClient, ResourceRef } from "@pstdio/sdk/extensions";
import { useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useLayoutEffect, useState } from "react";
import type {
  listReviewRequestsCommand,
  openReviewRequestCommand,
  readReviewRequestCommand,
  reviewCommand,
} from "../commands/review-requests";
import { type ReviewResponse, reviewPageSize } from "../data/review-request-types";
import { plannerTicketsChanged } from "../events";
import { usePlannerQuery } from "./use-planner-query";

export type TicketRequestsCommands = {
  "review-requests.read": typeof readReviewRequestCommand;
  "review-requests.list": typeof listReviewRequestsCommand;
  review: typeof reviewCommand;
  "review-requests.open": typeof openReviewRequestCommand;
};
export type TicketRequestsClient = ReturnType<typeof createWebviewClient<TicketRequestsCommands>>;
const events = [plannerTicketsChanged];

const matchesResponse = (left: ReviewResponse, right: ReviewResponse) => {
  if ("confirmed" in left || "confirmed" in right) return "confirmed" in left && "confirmed" in right;
  return (
    Object.keys(left.answers).length === Object.keys(right.answers).length &&
    Object.entries(left.answers).every(([key, answer]) => JSON.stringify(answer) === JSON.stringify(right.answers[key]))
  );
};

export const useTicketRequests = (client: TicketRequestsClient, resource: ResourceRef, pendingOnly = false) => {
  const scope = useWebviewScope(client.queries);
  const [offset, setOffset] = useState(0);
  const query = client.commands["review-requests.list"].query(
    { ticket: resource.id, offset, ...(pendingOnly ? { openOnly: true } : {}) },
    { resource, events, dependency: { resourceId: resource.id } },
  );
  const state = usePlannerQuery(client, query);
  const visible = useWebviewVisibility();
  // Check for new requests before leaving a retained empty page.
  const outside = state.value !== undefined && offset > 0 && offset >= state.value.total;
  useLayoutEffect(() => {
    if (!outside || !visible || state.error) return;
    const owner = new AbortController();
    void query.refresh(owner.signal).then(
      (fresh) => {
        if (owner.signal.aborted || query.isDisposed()) return;
        const { total } = fresh;
        if (offset >= total) setOffset(Math.max(0, Math.floor((total - 1) / reviewPageSize) * reviewPageSize));
      },
      () => {},
    ); // The observed query already exposes failures and Retry.
    return () => owner.abort();
  }, [outside, visible, query, offset, state.error]);
  const [owner, setOwner] = useState<{ query: typeof query; abort: AbortController }>();
  useLayoutEffect(() => {
    if (!visible) return;
    const abort = new AbortController();
    setOwner({ query, abort });
    return () => abort.abort();
  }, [query, visible]);
  const run = async <T>(action: () => Promise<T>) => {
    if (
      !visible ||
      !owner ||
      owner.query !== query ||
      owner.abort.signal.aborted ||
      client.queries.getScope() !== scope
    )
      return;
    return action();
  };
  const storedAnswerMatches = async (requestId: string, response: ReviewResponse) => {
    const request = await run(() => client.commands["review-requests.read"]({ requestId })).catch(() => undefined);
    return (
      request?.id === requestId &&
      request.ticketId === resource.id &&
      request.outcome?.kind === "answered" &&
      matchesResponse(request.outcome.response, response)
    );
  };
  const answer = async (requestId: string, response: ReviewResponse) => {
    const saved = await run(async () => {
      try {
        const result = await client.commands.review({
          requestId,
          response,
          ...(pendingOnly ? { openOnly: true } : {}),
        });
        if (!result) throw new DOMException("Review is no longer active", "AbortError");
        return true;
      } catch (error) {
        // A dropped reply or a failed notification can follow a committed answer.
        if (!pendingOnly || !(await storedAnswerMatches(requestId, response))) throw error;
        if (!query.isDisposed()) void query.refresh().catch(() => {});
        return true;
      }
    });
    if (!saved) throw new DOMException("Review is no longer active", "AbortError");
  };
  const openChat = (requestId: string) => run(() => client.commands["review-requests.open"]({ requestId }));
  return { ...state, answer, openChat, offset, setOffset };
};
