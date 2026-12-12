import { Grid, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Slider } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, usePageSelection } from "../view-context";
import { Cover } from "./boombox";
import { clockTime, useBoomboxAudio } from "./boombox-audio";
import { boomboxTracks } from "./boombox-data";
import { advanceBoombox, boomboxStore } from "./boombox-state";

export const BoomboxTransport = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(boomboxStore);
  const activeId = usePageSelection(host);
  const track = boomboxTracks.find((item) => item.id === activeId) ?? boomboxTracks[0];
  const visible = useWebviewVisibility();
  const player = useBoomboxAudio(
    track.id,
    state.playbackStartedAt,
    state.playing && visible,
    () => {
      void advanceBoombox(host, track.id);
    },
    () => {
      void boomboxStore.setState({ playing: false });
    },
  );
  const previous = boomboxTracks[(boomboxTracks.indexOf(track) + boomboxTracks.length - 1) % boomboxTracks.length];
  return (
    <Grid
      h="full"
      templateColumns="auto 1fr auto"
      alignContent="center"
      alignItems="center"
      columnGap="sm"
      rowGap="2xs"
      px="4.5"
      py="xs"
    >
      <Cover track={track} />
      <Stack gap="0" minW="0">
        <Text truncate fontWeight="bold">
          {track.title}
        </Text>
        <Text aria-live="polite" fontSize="xs" color="fg.muted" fontWeight="medium">
          {player.error || track.artist}
        </Text>
      </Stack>
      <HStack gap="1.5">
        <IconButton
          aria-label="Previous track"
          variant="ghost"
          size="sm"
          onClick={() => {
            player.enable();
            void host.page.updateParams({ selection: previous.id });
          }}
        >
          <ExampleIcon name="SkipBack" />
        </IconButton>
        <IconButton
          aria-label={state.playing ? "Pause" : "Play"}
          variant="ghost"
          size="sm"
          onClick={() => {
            player.enable();
            void boomboxStore.setState({ playing: !state.playing });
          }}
        >
          <ExampleIcon name={state.playing ? "Pause" : "Play"} />
        </IconButton>
        <IconButton
          aria-label="Next track"
          variant="ghost"
          size="sm"
          onClick={() => {
            player.enable();
            void advanceBoombox(host, track.id);
          }}
        >
          <ExampleIcon name="SkipForward" />
        </IconButton>
      </HStack>
      <HStack gridColumn="1 / -1" gap="1.5" fontFamily="mono" fontSize="2xs" color="fg.muted">
        <Text>{clockTime(player.elapsed)}</Text>
        <Slider
          aria-label={["Playback position"]}
          min={0}
          max={player.duration - 1}
          step={1}
          value={[Math.floor(player.elapsed)]}
          flex="1"
          minW="0"
          onValueChange={({ value }) => player.seek(value[0])}
        />
        <Text>{track.duration}</Text>
      </HStack>
    </Grid>
  );
};
