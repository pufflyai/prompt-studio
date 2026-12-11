import { Box, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { Slider } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, usePageSelection } from "../view-context";
import { kilnFrameCount, kilnFrameRate } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { kilnObjectState, kilnStore } from "./kiln-state";
import { RowButton } from "./row-button";

const framePosition = (frame: number) => `${((frame - 1) / (kilnFrameCount - 1)) * 100}%`;
const seek = (frame: number) => kilnStore.setState({ frame, playing: false });
const laneLabelWidth = "16";

export const KilnTimeline = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(host) ?? kilnObjects[0].id;
  const select = (id: string) => void host.page.updateParams({ selection: id });
  return (
    <Stack h="full" gap="0" px="md" py="1" fontFamily="heading" overflowY="auto">
      <HStack gap="xs" flexShrink={0}>
        <Text as="h2" fontWeight="bold" me="auto">
          Dope sheet
        </Text>
        <IconButton aria-label="First frame" size="xs" variant="ghost" onClick={() => seek(1)}>
          <ExampleIcon name="SkipBack" />
        </IconButton>
        <IconButton
          aria-label={state.playing ? "Pause animation" : "Play animation"}
          size="xs"
          variant="ghost"
          onClick={() =>
            kilnStore.setState({ playing: !state.playing, playbackStartedAt: Date.now(), frame: state.frame })
          }
        >
          <ExampleIcon name={state.playing ? "Pause" : "Play"} />
        </IconButton>
        <Text as="output" fontFamily="mono" fontSize="xs" color="fg.muted">
          Frame {state.frame} / {kilnFrameCount}
        </Text>
      </HStack>
      <HStack gap="xs" fontFamily="mono" fontSize="xs" color="fg.muted">
        <Text w={laneLabelWidth} flexShrink={0}>
          {kilnFrameRate} fps
        </Text>
        <Slider
          aria-label={["Animation frame"]}
          flex="1"
          size="sm"
          min={1}
          max={kilnFrameCount}
          step={1}
          value={[state.frame]}
          onValueChange={({ value }) => seek(value[0])}
        />
      </HStack>
      {kilnObjects.map((object) => {
        const keys = [1, ...kilnObjectState(state, object.id).positionKeys.map((key) => key.frame)];
        return (
          <HStack key={object.id} gap="xs" h="5" flexShrink={0}>
            <RowButton
              w={laneLabelWidth}
              h="full"
              flexShrink={0}
              aria-pressed={object.id === selectedId}
              color={object.id === selectedId ? "border.accent" : "fg.muted"}
              onClick={() => select(object.id)}
            >
              {object.name}
            </RowButton>
            <Box position="relative" flex="1" h="full" display="flex" borderBottomWidth="1px" borderColor="border">
              {Array.from({ length: 10 }, (_, column) => (
                <Box key={column} flex="1" borderRightWidth="1px" borderColor="border" />
              ))}
              {keys.map((frame) => (
                <IconButton
                  key={frame}
                  aria-label={`${object.name} keyframe ${frame}`}
                  variant="plain"
                  size="2xs"
                  minW="0"
                  boxSize="3"
                  position="absolute"
                  top="50%"
                  left={framePosition(frame)}
                  transform="translate(-50%, -50%)"
                  color="border.accent"
                  onClick={() => {
                    seek(frame);
                    select(object.id);
                  }}
                >
                  <ExampleIcon name="Diamond" fill="currentColor" />
                </IconButton>
              ))}
              <Box
                aria-hidden="true"
                position="absolute"
                insetY="0"
                w="1px"
                bg="border.accent"
                left={framePosition(state.frame)}
              />
            </Box>
          </HStack>
        );
      })}
    </Stack>
  );
};
