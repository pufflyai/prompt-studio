import type { createWebviewClient, ResourceRef } from "@pstdio/sdk/extensions";
import { useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useLayoutEffect, useState } from "react";
import type { listReviewRequestsCommand, openReviewRequestCommand, reviewCommand } from "../commands/review-requests";
import { reviewPageSize } from "../data/review-request-types";
import { plannerTicketsChanged } from "../events";
import { usePlannerQuery } from "./use-planner-query";

export type TicketRequestsCommands = {
  "review-requests.list": typeof listReviewRequestsCommand;
  review: typeof reviewCommand;
  "review-requests.open": typeof openReviewRequestCommand;
};
export type TicketRequestsClient = ReturnType<typeof createWebviewClient<TicketRequestsCommands>>;
const events = [plannerTicketsChanged];

export const useTicketRequests = (client: TicketRequestsClient, resource: ResourceRef, pendingOnly = false) => {
  const scope = useWebviewScope(client.queries);
  const [offset, setOffset] = useState(0);
  const query = client.commands["review-requests.list"].query(
    { ticket: resource.id, offset, ...(pendingOnly ? { openOnly: true } : {}) },
    { resource, events, dependency: { resourceId: resource.id } },
  );
  const state = usePlannerQuery(client, query);
  const visible = useWebviewVisibility();
  const total = state.value?.total;
  useLayoutEffect(() => {
    if (total !== undefined && offset > 0 && offset >= total)
      setOffset(Math.max(0, Math.floor((total - 1) / reviewPageSize) * reviewPageSize));
  }, [offset, total]);
  const [owner, setOwner] = useState<{ query: typeof query; abort: AbortController }>();
  useLayoutEffect(() => {
    if (!visible) return;
    const abort = new AbortController();
    setOwner({ query, abort });
    return () => abort.abort();
  }, [query, visible]);
  const run = async (action: () => Promise<unknown>) => {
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
  const answer = async (
    requestId: string,
    response: Parameters<TicketRequestsClient["commands"]["review"]>[0]["response"],
  ) => {
    const saved = await run(() => client.commands.review({ requestId, response }));
    // A retired form cannot report success and discard its draft.
    if (!saved) throw new DOMException("Review is no longer active", "AbortError");
    return saved;
  };
  const openChat = (requestId: string) => run(() => client.commands["review-requests.open"]({ requestId }));
  return { ...state, answer, openChat, offset, setOffset };
};
