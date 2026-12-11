import { Button, HStack, IconButton, Separator, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, usePageSelection } from "../view-context";
import { Cover } from "./boombox";
import { boomboxTracks } from "./boombox-data";
import { boomboxStore, nextBoomboxId } from "./boombox-state";
import { RowButton } from "./row-button";

export const SongDetails = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(boomboxStore);
  const activeId = usePageSelection(host) ?? boomboxTracks[0].id;
  const track = boomboxTracks.find((item) => item.id === activeId) ?? boomboxTracks[0];
  const queued = state.queueIds.length ? state.queueIds : [nextBoomboxId(track.id)];
  const upNext = queued.flatMap((id) => boomboxTracks.filter((item) => item.id === id));
  return (
    <ScrollArea h="full">
      <Stack gap="md" p="5" align="stretch">
        <Text fontSize="2xs" fontWeight="semibold" textTransform="uppercase" letterSpacing="widest" color="fg.muted">
          Now playing
        </Text>
        <Cover track={track} size="full" />
        <Stack gap="0">
          <Text as="h2" fontSize="2xl" fontWeight="bold" letterSpacing="tight" lineHeight="1.2">
            {track.title}
          </Text>
          <Text fontSize="md">{track.artist}</Text>
          <Text fontSize="xs" color="fg.muted">
            {track.album} · {track.duration}
          </Text>
        </Stack>
        <Separator />
        <HStack gap="xs">
          <ExampleIcon name="ListMusic" size={15} />
          <Text fontWeight="bold">Up next</Text>
        </HStack>
        {upNext.map((item, index) => (
          <HStack key={`${item.id}-${index}`} gap="1" className="group">
            <RowButton
              flex="1"
              minW="0"
              aria-label={`Play ${item.title} by ${item.artist}`}
              onClick={async () => {
                await boomboxStore.setState({
                  playing: true,
                  playbackStartedAt: Date.now(),
                  queueIds: state.queueIds.slice(index + 1),
                });
                await host.page.updateParams({ selection: item.id });
              }}
            >
              <Cover track={item} />
              <Stack gap="0" minW="0" textAlign="start">
                <Text truncate fontWeight="bold">
                  {item.title}
                </Text>
                <Text truncate fontSize="xs" color="fg.muted" fontWeight="medium">
                  {item.artist}
                </Text>
              </Stack>
            </RowButton>
            {/* Only queued tracks can be removed; the implied next track has no queue entry. Shown on hover or focus to keep the showcase row. */}
            {state.queueIds.length ? (
              <IconButton
                aria-label={`Remove ${item.title} from the queue`}
                size="xs"
                variant="ghost"
                opacity={0}
                _groupHover={{ opacity: 1 }}
                _focusVisible={{ opacity: 1 }}
                onClick={() =>
                  boomboxStore.setState((current) => ({
                    ...current,
                    queueIds: current.queueIds.filter((_, position) => position !== index),
                  }))
                }
              >
                <ExampleIcon name="X" />
              </IconButton>
            ) : null}
          </HStack>
        ))}
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            boomboxStore.setState((current) => ({ ...current, queueIds: [...current.queueIds, track.id] }))
          }
        >
          Queue this track
        </Button>
      </Stack>
    </ScrollArea>
  );
};
