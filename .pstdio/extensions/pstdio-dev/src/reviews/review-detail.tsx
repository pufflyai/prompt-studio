import { Box, HStack, IconButton, Portal, Stack } from "@chakra-ui/react";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { X } from "lucide-react";
import { type ComponentType, type ReactNode, useRef, useState } from "react";
import { Markdown, ReviewActivity } from "./activity";
import { DecisionForm, type FeedbackDraft } from "./decision-form";
import { ReviewCarousel } from "./review-carousel";
import type { Decision, Review, ScreenshotProps } from "./types";

interface Props {
  review: Review;
  /** The open screenshot. */
  index: number;
  onIndex: (index: number) => void;
  draft?: FeedbackDraft | null;
  onDraftChange: (draft: FeedbackDraft | null) => void;
  saving: boolean;
  navigation: ReactNode;
  Screenshot: ComponentType<ScreenshotProps>;
  onSave: (decision: Decision) => Promise<void>;
  onOpen?: (url: string) => void;
}

export const ReviewDetail = (props: Props) => {
  const { review, index, onIndex, draft, onDraftChange, saving, navigation, Screenshot, onSave, onOpen } = props;
  const [loaded, setLoaded] = useState("");
  const [expandedFor, setExpandedFor] = useState("");
  const preview = useRef<HTMLDivElement>(null);
  const image = review.images[index];
  // New evidence closes the full-size view.
  const expanded = expandedFor === review.fingerprint;
  return (
    <Stack p="md" gap="md">
      {image && (
        <Box ref={preview} h={{ base: "40dvh", md: "47dvh" }} minH="48">
          <ReviewCarousel
            key={review.fingerprint}
            review={review}
            index={index}
            Screenshot={Screenshot}
            onSelect={(next) => {
              if (!expanded) onIndex(next);
            }}
            onReady={setLoaded}
            onExpand={() => setExpandedFor(review.fingerprint)}
          />
        </Box>
      )}
      {review.brief && (
        <Box as="section" aria-label="Brief" maxW="3xl">
          <Markdown text={review.brief} onOpen={onOpen} />
        </Box>
      )}
      {review.decision?.status !== "implemented" && (
        <DecisionForm
          fingerprint={review.fingerprint}
          draft={draft}
          onDraftChange={onDraftChange}
          revision={review.revision}
          canApprove={!image || loaded === image.hash}
          decision={review.decision}
          saving={saving}
          onSave={onSave}
        />
      )}
      <ReviewActivity events={review.activity} onOpen={onOpen} />
      {image && (
        <Dialog.Root
          open={expanded}
          onOpenChange={({ open }) => setExpandedFor(open ? review.fingerprint : "")}
          placement="center"
          lazyMount
          unmountOnExit
          finalFocusEl={() => preview.current?.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]') ?? null}
        >
          <Portal>
            <Dialog.Backdrop />
            <Dialog.Positioner p="sm">
              <Dialog.Content maxW="full" w="full" h="full" maxH="full" m="0" p="sm" gap="xs">
                <HStack gap="xs">
                  <Dialog.Title flex="1" minW="0" truncate textStyle="label/M/medium">
                    #{review.pr} · {review.title}
                  </Dialog.Title>
                  {navigation}
                  <Dialog.CloseTrigger asChild>
                    <IconButton size="xs" variant="ghost" position="static" aria-label="Close preview">
                      <X />
                    </IconButton>
                  </Dialog.CloseTrigger>
                </HStack>
                <Box minH="0" flex="1">
                  <ReviewCarousel
                    key={review.fingerprint}
                    review={review}
                    index={index}
                    Screenshot={Screenshot}
                    onSelect={(next) => {
                      if (expanded) onIndex(next);
                    }}
                    onReady={setLoaded}
                  />
                </Box>
              </Dialog.Content>
            </Dialog.Positioner>
          </Portal>
        </Dialog.Root>
      )}
    </Stack>
  );
};
