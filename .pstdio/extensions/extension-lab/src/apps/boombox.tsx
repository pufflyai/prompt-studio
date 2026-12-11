import { Box, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { RecordPoster, RecordSleeve } from "./boombox-artwork";
import { type BoomboxTrack, boomboxTracks } from "./boombox-data";
import { boomboxStore, isLikedFilter, playBoombox } from "./boombox-state";
import { RowButton } from "./row-button";

interface CoverProps {
  track: BoomboxTrack;
  size?: string;
}

export const Cover = (props: CoverProps) => {
  const { track, size = "10" } = props;
  return (
    <Box flexShrink={0} w={size} aspectRatio="1" borderRadius="xs" overflow="hidden">
      <RecordSleeve index={boomboxTracks.indexOf(track)} album={track.album} />
    </Box>
  );
};

interface TrackRowProps {
  track: BoomboxTrack;
  current: boolean;
  liked: boolean;
  onPlay(): void;
}

const TrackRow = (props: TrackRowProps) => {
  const { track, current, liked, onPlay } = props;
  const position = String(boomboxTracks.indexOf(track) + 1).padStart(2, "0");
  return (
    <HStack gap="sm" py="compact" px="1.5" borderBottomWidth="1px" borderColor="border.subtle">
      <RowButton flex="1" aria-label={`Play ${track.title} by ${track.artist}`} onClick={onPlay}>
        <Box w="5" color={current ? "border.accent" : "fg.muted"} fontFamily="mono" fontSize="2xs" textAlign="center">
          {current ? <ExampleIcon name="AudioLines" size={14} /> : position}
        </Box>
        <Cover track={track} />
        <Stack gap="0" minW="0" textAlign="start">
          <Text truncate fontWeight="bold" fontSize="md" color={current ? "border.accent" : "fg"}>
            {track.title}
          </Text>
          <Text truncate fontSize="xs" color="fg.muted" fontWeight="medium">
            {track.artist}
          </Text>
        </Stack>
      </RowButton>
      <Text display={{ base: "none", sm: "block" }} fontSize="sm" color="fg.muted">
        {track.album}
      </Text>
      <IconButton
        aria-label={`${liked ? "Unlike" : "Like"} ${track.title}`}
        aria-pressed={liked}
        size="sm"
        variant="ghost"
        color={liked ? "border.accent" : "fg"}
        onClick={() =>
          boomboxStore.setState((state) => ({
            ...state,
            likedIds: state.likedIds.includes(track.id)
              ? state.likedIds.filter((id) => id !== track.id)
              : [...state.likedIds, track.id],
          }))
        }
      >
        <ExampleIcon name="Heart" />
      </IconButton>
      <Text fontFamily="mono" fontSize="2xs" color="fg.muted">
        {track.duration}
      </Text>
    </HStack>
  );
};

export const Playlist = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(boomboxStore);
  const liked = isLikedFilter(state.filter);
  const tracks = boomboxTracks.filter((track) => !liked || state.likedIds.includes(track.id));
  const activeId = usePageSelection(input.host) ?? boomboxTracks[0].id;
  return (
    <ScrollArea h="full">
      <HStack
        align={{ base: "center", sm: "end" }}
        gap={{ base: "md", md: "2xl" }}
        p={{ base: "lg", md: "2xl" }}
        bgGradient="to-b"
        gradientFrom="bg.accent-subtle"
        gradientTo="bg"
      >
        <Box w={{ base: "24", sm: "40", md: "52" }} flexShrink={0} boxShadow="md">
          <RecordPoster />
        </Box>
        <Stack gap="xs" minW="0">
          <Text fontSize="2xs" fontWeight="semibold" textTransform="uppercase" letterSpacing="widest" color="fg.muted">
            Ari Park’s playlist
          </Text>
          <Text as="h1" fontSize={{ base: "4xl", md: "6xl" }} fontWeight="bold" letterSpacing="tighter" lineHeight="1">
            {liked ? "Liked songs" : "Lazy Sunday"}
          </Text>
          <Text color="fg.muted" fontSize="md">
            {tracks.length} tracks · Warm electronics
          </Text>
          <Button
            alignSelf="start"
            variant="outline"
            size="sm"
            disabled={!tracks.length}
            onClick={() => void playBoombox(input.host, tracks[0].id)}
          >
            <ExampleIcon name="Play" size={14} /> Play collection
          </Button>
        </Stack>
      </HStack>
      <Stack gap="0" px={{ base: "compact", md: "xl" }} py="xs">
        {tracks.map((track) => (
          <TrackRow
            key={track.id}
            track={track}
            current={track.id === activeId}
            liked={state.likedIds.includes(track.id)}
            onPlay={() => void playBoombox(input.host, track.id)}
          />
        ))}
        {!tracks.length && <EmptyState title="Like a track to add it here." />}
      </Stack>
    </ScrollArea>
  );
};
