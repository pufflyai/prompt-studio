import { Box, Button, createListCollection, Flex, HStack, Select, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { type ComponentType, useEffect, useState } from "react";
import { DecisionForm, statusLabel } from "./decision-form";
import type { Decision, Review, ScreenshotProps } from "./types";

const reveal = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: "nearest" });

interface Props {
  reviews: Review[];
  refreshError?: string;
  saving: boolean;
  Screenshot: ComponentType<ScreenshotProps>;
  onSave: (review: Review, decision: Decision) => Promise<void>;
  onOpen?: (url: string) => void;
  onRefresh?: () => void;
}

export const Gallery = (props: Props) => {
  const { reviews, saving, Screenshot, onSave, onOpen, onRefresh } = props;
  const [dismissed, setDismissed] = useState(false);
  const [loaded, setLoaded] = useState("");
  const collection = createListCollection({
    items: reviews.map((row) => ({
      value: row.fingerprint,
      label: `#${row.pr} · ${row.title} · ${statusLabel(row.decision)}`,
      row,
    })),
  });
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
        (event.target instanceof Element && Boolean(event.target.closest("[data-scope=select]")))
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
        {props.refreshError && !dismissed ? (
          <Text role="alert" flex="1" color="fg.error" textStyle="label/S/regular" title={props.refreshError}>
            Refresh failed
          </Text>
        ) : (
          <Text flex="1" color="fg.muted" textStyle="label/S/regular">
            {pending} of {reviews.length} pending
          </Text>
        )}
        {onRefresh && (
          <Button
            variant="ghost"
            size="xs"
            disabled={saving}
            onClick={() => {
              setDismissed(false);
              onRefresh();
            }}
          >
            {props.refreshError && !dismissed ? "Retry" : "Refresh"}
          </Button>
        )}
        {props.refreshError && !dismissed && (
          <Button variant="ghost" size="xs" aria-label="Dismiss refresh error" onClick={() => setDismissed(true)}>
            ×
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
                  <Screenshot hash={image.hash} label={image.label} zoom={zoom} onReady={setLoaded} />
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
                revision={review.revision}
                canApprove={loaded === image.hash}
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
