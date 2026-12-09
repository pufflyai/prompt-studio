import "./boombox.css";
import { Box, HStack, IconButton, Input, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, type ExampleViewInput, usePageSelection } from "../view-context";
import { type BoomboxTrack, boomboxTracks } from "./boombox-data";
import { boomboxStore } from "./boombox-state";
import { BoomboxTransport } from "./boombox-transport";

const Artwork = (props: { size?: string; track: BoomboxTrack }) => (
  <Box
    aria-hidden="true"
    className={`lab-record-cover lab-sleeve-${boomboxTracks.indexOf(props.track)}`}
    flexShrink={0}
    boxSize={props.size ?? "12"}
  >
    <i />
    <b>{props.track.album}</b>
    <small>BB / 00{boomboxTracks.indexOf(props.track) + 1}</small>
  </Box>
);

export const Playlist = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(boomboxStore);
  const tracks = boomboxTracks.filter(
    (track) =>
      (state.filter !== "Liked songs" || state.likedIds.includes(track.id)) &&
      `${track.title} ${track.artist}`.toLowerCase().includes(state.query.toLowerCase()),
  );
  const activeId = usePageSelection(input.host) ?? boomboxTracks[0].id;
  const play = (track: BoomboxTrack) => {
    boomboxStore.setState({ playing: true, playbackStartedAt: Date.now() });
    void input.host.page.updateParams({ selection: track.id });
  };
  return (
    <Stack h="full" overflow="hidden" bg="bg" gap="0">
      <HStack p={{ base: "lg", md: "xl" }} align="end" bgGradient="to-b" gradientFrom="bg.muted" gradientTo="bg">
        <Box className="lab-record-poster" aria-hidden="true">
          <i />
          <strong>
            LAZY
            <br />
            SUNDAY
          </strong>
          <small>VOL. 01</small>
        </Box>
        <Stack gap="xs">
          <Text textStyle="label/XS">PLAYLIST</Text>
          <Text textStyle="display/XL/semibold">{state.filter === "Liked songs" ? "Liked songs" : "Lazy Sunday"}</Text>
          <Text color="fg.muted">Warm electronics for a slow start.</Text>
          <Text textStyle="paragraph/S/semibold">Ari Park · {tracks.length} tracks</Text>
          <IconButton
            aria-label="Play collection"
            alignSelf="start"
            disabled={!tracks.length}
            onClick={() => play(tracks[0])}
          >
            <ExampleIcon name="Play" />
          </IconButton>
        </Stack>
      </HStack>
      <Stack overflowY="auto" gap="xs" px={{ base: "md", md: "xl" }} py="lg">
        <HStack px="sm" color="fg.muted" textStyle="label/XS">
          <Text w="8">#</Text>
          <Text flex="1">TITLE</Text>
          <Text display={{ base: "none", lg: "block" }} flex="1">
            ALBUM
          </Text>
          <ExampleIcon name="Clock3" />
        </HStack>
        {state.filter === "Search" ? (
          <Input
            aria-label="Search tracks"
            placeholder="Search tracks"
            value={state.query}
            onChange={(event) => boomboxStore.setState({ query: event.target.value })}
          />
        ) : null}
        {!tracks.length && (
          <EmptyState title={state.filter === "Liked songs" ? "Like a track to add it here." : "No matching tracks."} />
        )}
        {tracks.map((track) => {
          const active = activeId === track.id;
          return (
            <HStack
              key={track.id}
              p="sm"
              borderRadius="md"
              bg={active ? "bg.active" : undefined}
              _hover={{ bg: "bg.hover" }}
              cursor="pointer"
              onClick={() => play(track)}
            >
              <IconButton
                aria-label={`Play ${track.title} by ${track.artist}`}
                size="xs"
                variant="ghost"
                color={active ? "fg.success" : "fg.muted"}
                onClick={(event) => {
                  event.stopPropagation();
                  play(track);
                }}
              >
                <ExampleIcon name={active && state.playing ? "AudioLines" : "Play"} />
              </IconButton>
              <HStack flex="1" minW="0">
                <Artwork track={track} />
                <Stack gap="0" minW="0">
                  <Text truncate color={active ? "fg.success" : "fg"} textStyle="paragraph/S/semibold">
                    {track.title}
                  </Text>
                  <Text truncate color="fg.muted" textStyle="paragraph/XS/regular">
                    {track.artist}
                  </Text>
                </Stack>
              </HStack>
              <Text display={{ base: "none", lg: "block" }} flex="1" color="fg.muted" textStyle="paragraph/S/regular">
                {track.album}
              </Text>
              <IconButton
                aria-label={state.likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
                size="xs"
                variant="ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  boomboxStore.setState((current) => ({
                    ...current,
                    likedIds: current.likedIds.includes(track.id)
                      ? current.likedIds.filter((id) => id !== track.id)
                      : [...current.likedIds, track.id],
                  }));
                }}
              >
                <ExampleIcon name="Heart" color={state.likedIds.includes(track.id) ? "fg.success" : "fg.muted"} />
              </IconButton>
              <Text w="10" color="fg.muted" textStyle="paragraph/S/regular">
                {track.duration}
              </Text>
            </HStack>
          );
        })}
      </Stack>
    </Stack>
  );
};

export const Queue = (props: { host: ExampleHost }) => {
  const state = useExampleStore(boomboxStore);
  const activeId = usePageSelection(props.host) ?? boomboxTracks[0].id;
  const queued = state.queueIds.flatMap((id) => boomboxTracks.filter((track) => track.id === id));
  return (
    <Stack h="full" p="md" gap="lg">
      <Stack gap="xs">
        <Text textStyle="heading/S/semibold">Queue</Text>
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          Playing now
        </Text>
        {boomboxTracks
          .filter((track) => track.id === activeId)
          .map((track) => (
            <HStack key={track.id}>
              <Artwork track={track} />
              <Stack gap="0">
                <Text textStyle="paragraph/S/semibold">{track.title}</Text>
                <Text color="fg.muted" textStyle="paragraph/XS/regular">
                  {track.artist}
                </Text>
              </Stack>
            </HStack>
          ))}
      </Stack>
      <Stack gap="sm">
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          Next up
        </Text>
        {!queued.length && <EmptyState title="The queue is empty." />}
        {queued.map((track, index) => (
          <HStack key={`${track.id}-${index}`}>
            <IconButton
              aria-label={`Play queued ${track.title}`}
              size="xs"
              variant="ghost"
              onClick={async () => {
                await boomboxStore.setState({
                  playing: true,
                  playbackStartedAt: Date.now(),
                  queueIds: state.queueIds.slice(index + 1),
                });
                await props.host.page.updateParams({ selection: track.id });
              }}
            >
              <ExampleIcon name="Play" />
            </IconButton>
            <Artwork track={track} />
            <Stack gap="0" flex="1">
              <Text textStyle="paragraph/S/semibold">{track.title}</Text>
              <Text color="fg.muted" textStyle="paragraph/XS/regular">
                {track.artist}
              </Text>
            </Stack>
            <IconButton
              aria-label={`Remove ${track.title} from queue`}
              size="xs"
              variant="ghost"
              onClick={() =>
                boomboxStore.setState({ queueIds: state.queueIds.filter((_id, position) => position !== index) })
              }
            >
              <ExampleIcon name="X" />
            </IconButton>
          </HStack>
        ))}
      </Stack>
    </Stack>
  );
};

export const Player = (props: { host: ExampleHost }) => <BoomboxTransport host={props.host} />;
