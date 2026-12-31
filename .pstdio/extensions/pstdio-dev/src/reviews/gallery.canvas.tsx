import "@pstdio/ui/style.css";
import { Box } from "@chakra-ui/react";
import { useState } from "react";
import { Gallery } from "./gallery";
import { ScreenshotImage } from "./review-carousel";
import { decisionEvent, type Review, type ScreenshotProps, type TicketRequest } from "./types";

const ago = (hours: number) => new Date(Date.now() - hours * 3600000).toISOString();
const source = "Sample build · 8e72f21";

const sample: Review[] = [
  "Compact toolbar",
  "Ticket details",
  "Store ticket history in its own table",
  "Search results",
  "Closed issue",
  "Reply actions",
].map((title, i) => ({
  title,
  pr: i + 1,
  source,
  description: "Compare the action placement and spacing at each width.",
  images: [
    { hash: "wide", label: "Wide" },
    { hash: "narrow", label: "Narrow" },
  ],
  previewExpiresAt: i ? undefined : ago(-1),
  fingerprint: title,
  revision: "",
  activity: [{ kind: "submitted", source, at: ago(26 + i) }],
  decision: null,
}));

sample[0]!.activity = [
  {
    kind: "updated",
    changes: "Moved the secondary actions into the menu to keep the ticket title visible.",
    source,
    at: ago(1),
  },
  { kind: "rejected", comment: "Keep the ticket title visible at the narrow width.", source, at: ago(20) },
  { kind: "submitted", source, at: ago(26) },
];
Object.assign(sample[2]!, {
  images: [],
  reasons: ["database", "architecture"],
  brief: `Ticket history moves out of the ticket record into its own table. Opening a ticket no longer loads every past edit.

## What changes

- A new \`ticket_history\` table with one row per edit
- A migration that copies existing history and keeps the old column until the next release

## Please decide

The migration cannot be undone after the old column is removed. Approve if one release is enough time to roll back.`,
} satisfies Partial<Review>);
sample[3]!.decision = { status: "rejected", comment: "Restore the shortcut." };
sample[3]!.activity.unshift({ kind: "rejected", comment: "Restore the shortcut.", source, at: ago(3) });
sample[4]!.decision = { status: "approved" };
sample[4]!.activity.unshift({ kind: "approved", source, at: ago(2) });
sample[5]!.decision = { status: "implemented" };
sample[5]!.activity.unshift({ kind: "implemented", source, at: ago(1) }, { kind: "approved", source, at: ago(4) });

const waiting: TicketRequest[] = [
  {
    id: "retention",
    title: "Choose how long deleted tickets stay recoverable",
    instructions: "Cleanup is ready except for this limit. A longer period uses more storage on every device.",
    requestedAt: ago(5),
    ticket: { id: "ticket", label: "PS-12", title: "Clean up deleted tickets", target: { kind: "href", href: "#" } },
    request: {
      kind: "decision",
      questions: [
        {
          id: "period",
          label: "How long should deleted tickets stay recoverable?",
          required: true,
          input: {
            kind: "single-choice",
            options: [
              { id: "month", label: "30 days" },
              { id: "quarter", label: "90 days" },
              { id: "forever", label: "Until someone empties the trash" },
            ],
          },
        },
      ],
    },
  },
];

const screenshot = (hash: string) => {
  const width = hash === "wide" ? 1200 : 480;
  return (
    "data:image/svg+xml," +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="680">
  <rect width="100%" height="100%" fill="#f3f5f7"/><rect width="100%" height="80" fill="white"/>
  <text x="32" y="51" font-family="sans-serif" font-size="24">Tickets</text>
  <rect x="${width - 150}" y="18" width="120" height="44" rx="8" fill="#273447"/>
  <text x="${width - 120}" y="47" fill="white" font-family="sans-serif" font-size="20">+ New</text></svg>`)
  );
};

const ExampleImage = (props: ScreenshotProps) => <ScreenshotImage {...props} src={screenshot(props.hash)} />;

export default { title: "Extensions/Prompt Studio Dev/Reviews", fullscreen: true };
export const ReviewGallery = () => {
  const [opened, setOpened] = useState("");
  const [reviews, setReviews] = useState(sample);
  const [requests, setRequests] = useState(waiting);
  return (
    <Box h="100dvh">
      {opened && <Box role="status">Sample link opened: {opened}</Box>}
      <Gallery
        reviews={reviews}
        requests={requests}
        onOpen={setOpened}
        onOpenTicket={({ ticket }) => setOpened(ticket.label)}
        onAnswer={async (request) => setRequests((rows) => rows.filter((row) => row !== request))}
        onPreview={async (review) => setOpened(review.title)}
        saving={false}
        Screenshot={ExampleImage}
        onSave={async (review, decision) =>
          setReviews((rows) =>
            rows.map((row) =>
              row === review
                ? {
                    ...row,
                    decision,
                    activity: [decisionEvent(decision, row.source, new Date().toISOString()), ...row.activity],
                  }
                : row,
            ),
          )
        }
      />
    </Box>
  );
};
