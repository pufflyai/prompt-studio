import { EmptyState } from "@pstdio/ui";
import { defineReviewView } from "./review-view";
import { TicketRequests } from "./ticket-requests";

export default defineReviewView(({ client, resource, t }) =>
  resource ? (
    <TicketRequests client={client} resource={resource} t={t} />
  ) : (
    <EmptyState title={t("reviewQueue.openTicket", "Open a ticket to read its requests.")} />
  ),
);
