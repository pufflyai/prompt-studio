import { CircleQuestionMark, ClipboardCheck, Database, Gauge, Images, Layers, Network } from "lucide-react";
import type { Review, TicketRequest } from "./types";

export const groups = [
  { id: "pending", label: "To review" },
  { id: "changes-requested", label: "Changes requested" },
  { id: "rejected", label: "Rejected" },
  { id: "approved", label: "Approved" },
  { id: "implemented", label: "Implemented" },
] as const;

export const reasons = {
  visual: { label: "Visual change", icon: Images },
  architecture: { label: "Architecture", icon: Network },
  database: { label: "Database schema", icon: Database },
  large: { label: "Large change", icon: Layers },
  benchmark: { label: "Benchmark", icon: Gauge },
};

export const requestKinds = {
  decision: { label: "Decision", icon: CircleQuestionMark },
  task: { label: "Task", icon: ClipboardCheck },
};

export const reasonsOf = (review: Review) => review.reasons ?? ["visual" as const];

interface ItemBase {
  id: string;
  group: (typeof groups)[number]["id"];
  title: string;
  /** Changes when the evidence does. */
  version: string;
}
export type QueueItem = ItemBase &
  ({ review: Review; request?: undefined } | { request: TicketRequest; review?: undefined });

/** Open ticket decisions come first: they block work that has not produced a PR yet. */
export const queueItems = (reviews: Review[], requests: TicketRequest[]): QueueItem[] => [
  ...requests.map((request) => ({
    id: `request-${request.id}`,
    group: "pending" as const,
    title: request.title,
    version: request.id,
    request,
  })),
  ...reviews.map((review) => ({
    id: `pr-${review.pr}`,
    group: review.decision?.status ?? ("pending" as const),
    title: review.title,
    version: review.fingerprint,
    review,
  })),
];
