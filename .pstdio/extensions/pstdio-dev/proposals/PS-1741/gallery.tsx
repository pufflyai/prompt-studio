import { Box, Button, createListCollection, Flex, HStack, Select, Stack, Text } from "@chakra-ui/react";
import { ScopedDialog as Dialog, EmptyState, Portal, ScrollArea } from "@pstdio/ui";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { DecisionForm, type FeedbackDraft, statusLabel } from "../../src/visual-reviews/decision-form";
import { LivePreview } from "./live-preview";
import type { Decision, Review, ScreenshotProps } from "./types";

const reveal = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: "nearest" });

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

export const Gallery = (props: Props) => {
  const { reviews, saving, Screenshot, onSave, onOpen, onRefresh, onPreview } = props;
  const [dismissed, setDismissed] = useState<Error | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FeedbackDraft | null>>({});
  const [loaded, setLoaded] = useState("");
  const collection = createListCollection({
    items: reviews.map((row) => ({
      value: row.fingerprint,
      label: `#${row.pr} · ${row.title} · ${statusLabel(row.decision)}`,
      row,
    })),
  });
  const [selected, setSelected] = useState({ fingerprint: "", index: 0 });
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const position = Math.max(
    0,
    reviews.findIndex((r) => r.fingerprint === selected.fingerprint),
  );
  const review = reviews[position];
  const index = review?.fingerprint === selected.fingerprint ? selected.index : 0;
  const image = review?.images[index];
  const select = (row: Review, offset = 0) => {
    setSelected({ fingerprint: row.fingerprint, index: offset });
  };
  const move = (delta: number) => {
    if (!review || saving) return;
    if (review.images[index + delta]) return select(review, index + delta);
    const next = reviews[position + delta];
    if (next) select(next, delta < 0 ? next.images.length - 1 : 0);
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof Element && Boolean(event.target.closest("[data-scope=select]")))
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
  const atEnd = saving || (position === reviews.length - 1 && index === (review?.images.length ?? 0) - 1);
  return (
    <Stack gap="0" h="full">
      {!review || !image ? (
        <EmptyState
          title="No screenshots to review"
          description="Import a gallery using the instructions in the Prompt Studio Dev README, then reopen this page."
        />
      ) : (
        <Flex flex="1" minH="0">
          <ScrollArea hideBelow="md" w="64" flexShrink={0} borderRightWidth="1px" borderColor="border.subtle">
            <Stack p="xs" gap="2xs">
              {reviews.map((row) => (
                <Button
                  key={row.pr}
                  ref={row === review ? reveal : undefined}
                  variant={row === review ? "subtle" : "ghost"}
                  aria-current={row === review ? "true" : undefined}
                  disabled={saving}
                  h="auto"
                  py="sm"
                  px="sm"
                  justifyContent="start"
                  onClick={() => select(row)}
                >
                  <Stack textAlign="left" gap="3xs" minW="0">
                    <Text textStyle="label/S/regular" color="fg.muted">
                      #{row.pr} · {statusLabel(row.decision)}
                    </Text>
                    <Text whiteSpace="normal" textStyle="label/M/medium">
                      {row.title}
                    </Text>
                  </Stack>
                </Button>
              ))}
            </Stack>
          </ScrollArea>
          <ScrollArea key={review.fingerprint} flex="1" minW="0">
            <Stack p="md" gap="sm">
              <Select.Root
                hideFrom="md"
                collection={collection}
                disabled={saving}
                value={[review.fingerprint]}
                onValueChange={(event) => {
                  if (event.items[0]) select(event.items[0].row);
                }}
                size="sm"
              >
                <Select.Control>
                  <Select.Trigger aria-label="Choose review">
                    <Select.ValueText />
                  </Select.Trigger>
                  <Select.IndicatorGroup>
                    <Select.Indicator />
                  </Select.IndicatorGroup>
                </Select.Control>
                <Select.Positioner>
                  <Select.Content>
                    <ScrollArea maxH="xs">
                      {collection.items.map((item) => (
                        <Select.Item item={item} key={item.value}>
                          <Select.ItemText>{item.label}</Select.ItemText>
                          <Select.ItemIndicator />
                        </Select.Item>
                      ))}
                    </ScrollArea>
                  </Select.Content>
                </Select.Positioner>
              </Select.Root>

              <HStack wrap="wrap">
                <Text flex="1" textStyle="heading/S">
                  {review.title}
                </Text>
                <Text role="status" textStyle="label/M/medium">
                  {statusLabel(review.decision)}
                </Text>
                {props.refreshError && props.refreshError !== dismissed && (
                  <HStack gap="xs">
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
              <HStack wrap="wrap" gap="xs">
                {review.images.map((item, i) => (
                  <Button
                    key={item.hash + item.label}
                    size="xs"
                    aria-pressed={i === index}
                    variant={i === index ? "subtle" : "ghost"}
                    onClick={() => select(review, i)}
                  >
                    {item.label}
                  </Button>
                ))}
              </HStack>
              <Box
                h={{ base: "34dvh", md: "50dvh" }}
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
                draft={drafts[review.fingerprint]}
                onDraftChange={(draft) => setDrafts((current) => ({ ...current, [review.fingerprint]: draft }))}
                revision={review.revision}
                canApprove={loaded === image.hash}
                decision={review.decision}
                saving={saving}
                onSave={(choice) => onSave(review, choice)}
              />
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
        </Flex>
      )}
    </Stack>
  );
};
