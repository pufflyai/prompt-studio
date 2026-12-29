import { Box, Button, Flex, HStack, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { type ReactNode, useEffect, useState } from "react";
import { DecisionForm, statusLabel } from "./decision-form";
import type { Decision, Review } from "./types";

const reveal = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: "nearest" });

interface Props {
  reviews: Review[];
  saving: boolean;
  renderImage: (hash: string, label: string, zoom: boolean) => ReactNode;
  onSave: (review: Review, decision: Decision) => Promise<void>;
  onOpen?: (url: string) => void;
  onRefresh?: () => void;
}

export const Gallery = ({ reviews, saving, renderImage, onSave, onOpen, onRefresh }: Props) => {
  const [selected, setSelected] = useState({ fingerprint: "", index: 0 });
  const [zoom, setZoom] = useState(false);
  const position = Math.max(
    0,
    reviews.findIndex((r) => r.fingerprint === selected.fingerprint),
  );
  const review = reviews[position];
  const index = review?.fingerprint === selected.fingerprint ? selected.index : 0;
  const image = review?.images[index];
  const select = (row: Review, offset = 0) => {
    setSelected({ fingerprint: row.fingerprint, index: offset });
    setZoom(false);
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
        event.target instanceof HTMLSelectElement
      )
        return;
      if (event.key === "Escape") setZoom(false);
      if (zoom || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const pending = reviews.filter((row) => !row.decision).length;
  return (
    <Stack gap="0" h="full">
      <HStack p="sm" borderBottomWidth="1px" borderColor="border.subtle">
        <Text textStyle="label/M/medium">Visual reviews</Text>
        <Text flex="1" color="fg.muted" textStyle="label/S/regular">
          {pending} of {reviews.length} pending
        </Text>
        {onRefresh && (
          <Button variant="ghost" size="xs" disabled={saving} onClick={onRefresh}>
            Refresh
          </Button>
        )}
      </HStack>
      {!review || !image ? (
        <EmptyState
          title="No screenshots to review"
          description="Import a gallery using the instructions in the Prompt Studio Dev README, then refresh."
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
              <NativeSelect.Root hideFrom="md" disabled={saving}>
                <NativeSelect.Field
                  aria-label="Review"
                  value={position}
                  onChange={(event) => select(reviews[Number(event.target.value)]!)}
                >
                  {reviews.map((row, i) => (
                    <option key={row.pr} value={i}>
                      #{row.pr} · {row.title} · {statusLabel(row.decision)}
                    </option>
                  ))}
                </NativeSelect.Field>
                <NativeSelect.Indicator />
              </NativeSelect.Root>
              <HStack wrap="wrap">
                <Text flex="1" textStyle="heading/S">
                  {review.title}
                </Text>
                <Text role="status" textStyle="label/M/medium">
                  {statusLabel(review.decision)}
                </Text>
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
                <ScrollArea key={image.hash + zoom} h="full" showHorizontalScrollbar contentProps={{ h: "full" }}>
                  {renderImage(image.hash, image.label, zoom)}
                </ScrollArea>
              </Box>
              <HStack wrap="wrap" gap="xs">
                <Button size="xs" variant="ghost" onClick={() => setZoom(!zoom)}>
                  {zoom ? "Fit image" : "Actual size"}
                </Button>
                <Text flex="1" textAlign="end" color="fg.muted" textStyle="label/S/regular">
                  {index + 1} / {review.images.length}
                </Text>
                <Button size="xs" variant="outline" disabled={saving || (!position && !index)} onClick={() => move(-1)}>
                  Back
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={saving || (position === reviews.length - 1 && index === review.images.length - 1)}
                  onClick={() => move(1)}
                >
                  Next
                </Button>
              </HStack>
              <DecisionForm
                key={review.revision}
                decision={review.decision}
                saving={saving}
                onSave={(choice) => onSave(review, choice)}
              />
            </Stack>
          </ScrollArea>
        </Flex>
      )}
    </Stack>
  );
};
