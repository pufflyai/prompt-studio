import { useState } from "react";
import { ReviewQueueLayout } from "./review-queue-layout";
import { type ReviewDraft, ReviewDrafts } from "./review-requests/review-drafts";
import { defineReviewView } from "./review-view";
import { TicketRequests } from "./ticket-requests";
import { useReviewQueue } from "./use-review-queue";

export default defineReviewView(function ReviewQueue({ client, t }) {
  const { current, onAnswered, ...list } = useReviewQueue(client);
  const [drafts] = useState(() => new Map<string, ReviewDraft>());
  return (
    <ReviewQueueLayout {...list} selectedId={current?.id} t={t}>
      {current && (
        <ReviewDrafts.Provider value={drafts}>
          <TicketRequests
            key={current.id}
            client={client}
            resource={{ ...current.resource, label: [current.resource.shorthand, current.values.title].join(" ") }}
            pendingOnly
            onAnswered={onAnswered}
            t={t}
          />
        </ReviewDrafts.Provider>
      )}
    </ReviewQueueLayout>
  );
});
