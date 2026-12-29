import { Box, Button, Flex, HStack, Stack, Text } from "@chakra-ui/react";
import { ScopedDialog as Dialog, EmptyState, Portal, ScrollArea, SegmentedControl } from "@pstdio/ui";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { ReviewActivity, reviewStatus, Status } from "./activity";
import { DecisionForm, type FeedbackDraft } from "./decision-form";
import { LivePreview } from "./live-preview";
import { groupOf, Queue } from "./queue";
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
  const trigger = useRef<HTMLButtonElement>(null);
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
  const captions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!image) return;
    captions.current
      ?.querySelectorAll('[role="radio"]')
      [index]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [image, index]);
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
    if (review.images[index + delta]) return select(review, index + delta);
    const next = group[position + delta];
    if (next) select(next, delta < 0 ? next.images.length - 1 : 0);
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof Element && Boolean(event.target.closest("[data-scope=select], [role=radiogroup]")))
      )
        return;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const atStart = saving || (!position && !index);
  const atEnd = saving || (position === group.length - 1 && index === (review?.images.length ?? 0) - 1);
  return (
    <Stack gap="0" h="full">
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
                    <Text flex="1" minW="32" overflowWrap="anywhere" textStyle="heading/S">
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
                        PR #{review.pr} ↗
                      </Button>
                    )}
                  </HStack>
                  <Text>{review.description}</Text>
                  <Text textStyle="label/S/regular" color="fg.muted">
                    {review.source}
                  </Text>
                  <ScrollArea contentRef={captions} showHorizontalScrollbar showVerticalScrollbar={false}>
                    <SegmentedControl
                      aria-label="Screenshots"
                      size="xs"
                      value={String(index)}
                      options={review.images.map((item, i) => ({ value: String(i), label: item.label }))}
                      onValueChange={(value) => select(review, Number(value))}
                      disabled={saving}
                    />
                  </ScrollArea>
                  <Box
                    h={{ base: "34dvh", md: "41dvh" }}
                    borderWidth="1px"
                    borderColor="border.subtle"
                    borderRadius="md"
                    overflow="hidden"
                  >
                    <Screenshot key={image.hash} hash={image.hash} label={image.label} onReady={setLoaded} />
                  </Box>
                  <HStack wrap="wrap" gap="xs">
                    <Button
                      ref={trigger}
                      size="xs"
                      variant="outline"
                      aria-haspopup="dialog"
                      onClick={() => setExpanded(true)}
                    >
                      Maximize
                    </Button>
                    <Text flex="1" textAlign="end" color="fg.muted" textStyle="label/S/regular">
                      {index + 1} / {review.images.length}
                    </Text>
                    <Button size="xs" variant="outline" disabled={atStart} onClick={() => move(-1)}>
                      Back
                    </Button>
                    <Button size="xs" variant="outline" disabled={atEnd} onClick={() => move(1)}>
                      Next
                    </Button>
                  </HStack>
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
                finalFocusEl={() => trigger.current}
              >
                <Portal>
                  <Dialog.Backdrop />
                  <Dialog.Positioner p="sm">
                    <Dialog.Content maxW="full" w="full" h="full" maxH="full" m="0" p="sm" gap="xs">
                      <Box minH="0" flex="1">
                        <Screenshot key={image.hash} hash={image.hash} label={image.label} onReady={setLoaded} />
                      </Box>
                      <HStack gap="xs">
                        <Dialog.Title flex="1" minW="0" truncate textStyle="label/M/medium">
                          #{review.pr} · {image.label}
                        </Dialog.Title>
                        <Button size="xs" variant="outline" disabled={atStart} onClick={() => move(-1)}>
                          Back
                        </Button>
                        <Button size="xs" variant="outline" disabled={atEnd} onClick={() => move(1)}>
                          Next
                        </Button>
                        <Dialog.CloseTrigger asChild>
                          <Button size="xs" variant="ghost" position="static" aria-label="Close preview">
                            Close
                          </Button>
                        </Dialog.CloseTrigger>
                      </HStack>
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
