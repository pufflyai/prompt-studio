import { HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Slider } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, usePageSelection } from "../view-context";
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
  return (
    <HStack h="full" px="md" gap="md" minW="0" flexWrap="wrap" alignContent="center">
      <Stack minW="0" flex="1" gap="0">
        <Text truncate textStyle="paragraph/S/semibold">
          {track.title}
        </Text>
        <Text truncate color="fg.muted" textStyle="paragraph/XS/regular">
          {track.artist}
        </Text>
        {player.error && <Text role="status">{player.error}</Text>}
      </Stack>
      <HStack gap="xs">
        <IconButton
          aria-label="Previous track"
          variant="ghost"
          onClick={() => {
            player.enable();
            void host.page.updateParams({
              selection:
                boomboxTracks[(boomboxTracks.indexOf(track) + boomboxTracks.length - 1) % boomboxTracks.length].id,
            });
          }}
        >
          <ExampleIcon name="SkipBack" />
        </IconButton>
        <IconButton
          aria-label={state.playing ? "Pause" : "Play"}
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
          onClick={() => {
            player.enable();
            void advanceBoombox(host, track.id);
          }}
        >
          <ExampleIcon name="SkipForward" />
        </IconButton>
      </HStack>
      <HStack flex="2" minW="28" gap="sm">
        <Text textStyle="paragraph/XS/regular">{clockTime(player.elapsed)}</Text>
        <Slider
          aria-label={["Playback position"]}
          min={0}
          max={player.duration - 1}
          step={1}
          value={[Math.floor(player.elapsed)]}
          flex="1"
          minW="12"
          onValueChange={({ value }) => player.seek(value[0])}
        />
        <Text textStyle="paragraph/XS/regular">{track.duration}</Text>
      </HStack>
      <IconButton
        aria-label="Add current track to queue"
        variant="ghost"
        onClick={() => boomboxStore.setState((state) => ({ ...state, queueIds: [...state.queueIds, track.id] }))}
      >
        <ExampleIcon name="ListMusic" />
      </IconButton>
    </HStack>
  );
};
