import { Box, Image } from "@chakra-ui/react";
import { useState } from "react";
import { decisionEvent, type Review, type ScreenshotProps } from "../../src/visual-reviews/types";
import { Gallery } from "./gallery";

const sample: Review[] = ["Compact toolbar", "Ticket details", "Expired preview", "Search results", "Closed issue"].map(
  (title, i) => ({
    title,
    pr: i + 1,
    source: "Sample build · 8e72f21",
    description: "Compare the action placement and spacing at each width.",
    images: [
      { hash: "wide", label: "Wide" },
      { hash: "narrow", label: "Narrow" },
    ],
    previewExpiresAt: i === 1 ? undefined : new Date(Date.now() + (i ? -1 : 1) * 3600000).toISOString(),
    fingerprint: title,
    revision: "",
    activity: [{ kind: "submitted", source: "Sample build · 8e72f21" }],
    decision: null,
  }),
);

sample[0]!.activity = [
  {
    kind: "updated",
    changes: "Moved the secondary actions into the menu to keep the ticket title visible.",
    source: sample[0]!.source,
  },
  { kind: "rejected", comment: "Keep the ticket title visible at the narrow width.", source: "Sample build · e12a2c3" },
  { kind: "submitted", source: "Sample build · e12a2c3" },
];
sample[3]!.decision = { status: "rejected", comment: "Restore the shortcut." };
sample[3]!.activity.unshift({ kind: "rejected", comment: "Restore the shortcut.", source: sample[3]!.source });
sample[4]!.decision = { status: "approved" };
sample[4]!.activity.unshift({ kind: "approved", source: sample[4]!.source });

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

const ExampleImage = (props: ScreenshotProps) => {
  const { hash, label, onReady } = props;
  return (
    <Image
      src={screenshot(hash)}
      alt={label}
      onLoad={() => onReady(hash)}
      maxW="full"
      h="full"
      w="full"
      objectFit="contain"
    />
  );
};

export default { title: "Proposals/PS-1746 Visual review queue", fullscreen: true };
export const ReviewGallery = () => {
  const [opened, setOpened] = useState("");
  const [reviews, setReviews] = useState(sample);
  return (
    <Box h="100dvh">
      {opened && <Box role="status">Sample preview opened for {opened}</Box>}
      <Gallery
        reviews={reviews}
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
