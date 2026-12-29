import { Box, Button, Flex, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { ScopedDialog as Dialog, EmptyState, Portal, ScrollArea, Tooltip } from "@pstdio/ui";
import { ArrowLeft, ArrowRight, ExternalLink, X } from "lucide-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { ReviewActivity, reviewStatus, Status } from "./activity";
import { DecisionForm, type FeedbackDraft } from "./decision-form";
import { LivePreview } from "./live-preview";
import { groupOf, Queue } from "./queue";
import { ReviewCarousel } from "./review-carousel";
import type { Decision, Review, ScreenshotProps } from "./types";

interface Props {
  reviews: Review[];
  refreshError?: Error | null;
  saving: boolean;
  Screenshot: ComponentType<ScreenshotProps>;
  onSave: (review: Review, decision: Decision) => Promise<void>;
  onOpen?: (url: string) => void;
  onPreview?: (review: Review) => Promise<void>;
  onRefresh?: () => void;
}

const selection = (row?: Review, index = 0) => ({
  pr: row?.pr,
  fingerprint: row?.fingerprint,
  index,
  browse: !!row?.decision,
});

export const Gallery = (props: Props) => {
  const { reviews, saving, Screenshot, onSave, onOpen, onRefresh, onPreview } = props;
  const [dismissed, setDismissed] = useState<Error | null>(null);
  const [drafts, setDrafts] = useState<Record<number, FeedbackDraft | null>>({});
  const [loaded, setLoaded] = useState("");
  const pending = reviews.filter((row) => !row.decision);
  const [selected, setSelected] = useState(() => selection(pending[0]));
  const [expanded, setExpanded] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The host opens this view in a frame. Give arrow shortcuts a target on entry.
    if (document.activeElement === document.body && gallery.current?.checkVisibility()) {
      gallery.current.focus({ preventScroll: true });
    }
  }, []);
  const review =
    reviews.find((row) => row.pr === selected.pr && (selected.browse || !row.decision || drafts[row.pr])) ?? pending[0];
  // Keep the open PR stable when a background handoff changes queue order.
  if (review?.fingerprint !== selected.fingerprint) {
    setSelected(selection(review));
    setExpanded(false);
  }
  const group = review ? reviews.filter((row) => groupOf(row) === groupOf(review)) : [];
  const position = review ? group.indexOf(review) : -1;
  const index = review?.fingerprint === selected.fingerprint ? selected.index : 0;
  const image = review?.images[index];
  const select = (row: Review, offset = 0) => {
    setSelected(selection(row, offset));
  };
  const save = async (choice: Decision) => {
    if (!review) return;
    await onSave(review, choice);
    if (!review.decision) {
      const next = pending[position + 1] ?? pending.find((row) => row.pr !== review.pr);
      setSelected(selection(next));
    }
  };
  const move = (delta: number) => {
    if (!review || saving) return;
    const next = group[position + delta];
    if (next) select(next);
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof Element &&
          Boolean(event.target.closest("[data-scope=select], input, [contenteditable=true]")))
      )
        return;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      move(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const reviewControls = (
    <HStack gap="xs">
      <Tooltip content="Previous review (←)">
        <IconButton
          aria-label="Previous review"
          aria-keyshortcuts="ArrowLeft"
          size="xs"
          variant="outline"
          disabled={saving || position <= 0}
          onClick={() => move(-1)}
        >
          <ArrowLeft />
        </IconButton>
      </Tooltip>
      <Tooltip content="Next review (→)">
        <IconButton
          aria-label="Next review"
          aria-keyshortcuts="ArrowRight"
          size="xs"
          variant="outline"
          disabled={saving || position === group.length - 1}
          onClick={() => move(1)}
        >
          <ArrowRight />
        </IconButton>
      </Tooltip>
    </HStack>
  );
  return (
    <Stack ref={gallery} tabIndex={-1} gap="0" h="full">
      {props.refreshError && props.refreshError !== dismissed && (
        <HStack gap="xs" px="md" py="xs">
          <Text role="alert" color="fg.error" textStyle="label/S/regular" title={props.refreshError.message}>
            Could not update
          </Text>
          <Button variant="ghost" size="xs" onClick={onRefresh}>
            Retry
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Dismiss error"
            onClick={() => setDismissed(props.refreshError ?? null)}
          >
            ×
          </Button>
        </HStack>
      )}
      {!reviews.length ? (
        <EmptyState
          title="No screenshots to review"
          description="Publish a visual review using the instructions in the Prompt Studio Dev README."
        />
      ) : (
        <Flex flex="1" minH="0" direction={{ base: "column", md: "row" }}>
          <Queue reviews={reviews} selected={review} disabled={saving} onSelect={select} />
          {!review || !image ? (
            <Box flex="1">
              <EmptyState
                title="All caught up"
                description="No reviews are waiting. Open a previous decision to see its activity."
              />
            </Box>
          ) : (
            <>
              <ScrollArea key={review.pr} flex="1" minW="0">
                <Stack p="md" gap="sm">
                  <HStack wrap="wrap">
                    <Text flex={{ base: "1 0 100%", md: "1" }} minW="32" overflowWrap="anywhere" textStyle="heading/S">
                      {review.title}
                    </Text>
                    <Box role="status">
                      <Status kind={reviewStatus(review)} />
                    </Box>
                    {review.previewExpiresAt && onPreview && (
                      <LivePreview
                        key={review.previewExpiresAt}
                        expiresAt={review.previewExpiresAt}
                        onOpen={() => onPreview(review)}
                      />
                    )}
                    {onOpen && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onOpen(`https://github.com/pufflyai/prompt-studio/pull/${review.pr}`)}
                      >
                        PR #{review.pr} <ExternalLink />
                      </Button>
                    )}
                    {reviewControls}
                  </HStack>
                  <Text>{review.description}</Text>
                  <Text textStyle="label/S/regular" color="fg.muted">
                    {review.source}
                  </Text>
                  <Box ref={preview} h={{ base: "40dvh", md: "47dvh" }} minH="48">
                    <ReviewCarousel
                      key={review.fingerprint}
                      review={review}
                      index={index}
                      Screenshot={Screenshot}
                      onSelect={(i) => {
                        if (!expanded) select(review, i);
                      }}
                      onReady={setLoaded}
                      onExpand={() => setExpanded(true)}
                    />
                  </Box>
                  <DecisionForm
                    fingerprint={review.fingerprint}
                    draft={drafts[review.pr]}
                    onDraftChange={(draft) => {
                      setDrafts((current) => ({ ...current, [review.pr]: draft }));
                    }}
                    revision={review.revision}
                    canApprove={loaded === image.hash}
                    decision={review.decision}
                    saving={saving}
                    onSave={save}
                  />
                  <ReviewActivity events={review.activity} />
                </Stack>
              </ScrollArea>
              <Dialog.Root
                open={expanded}
                onOpenChange={({ open }) => setExpanded(open)}
                placement="center"
                lazyMount
                unmountOnExit
                finalFocusEl={() =>
                  preview.current?.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]') ?? null
                }
              >
                <Portal>
                  <Dialog.Backdrop />
                  <Dialog.Positioner p="sm">
                    <Dialog.Content maxW="full" w="full" h="full" maxH="full" m="0" p="sm" gap="xs">
                      <HStack gap="xs">
                        <Dialog.Title flex="1" minW="0" truncate textStyle="label/M/medium">
                          #{review.pr} · {review.title}
                        </Dialog.Title>
                        {reviewControls}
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
                          onSelect={(i) => {
                            if (expanded) select(review, i);
                          }}
                          onReady={setLoaded}
                        />
                      </Box>
                    </Dialog.Content>
                  </Dialog.Positioner>
                </Portal>
              </Dialog.Root>
            </>
          )}
        </Flex>
      )}
    </Stack>
  );
};
