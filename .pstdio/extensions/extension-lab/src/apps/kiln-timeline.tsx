import { Box, Button, chakra, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { Slider } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleHost, usePageSelection } from "../view-context";
import { kilnFrameCount, kilnFrameRate, kilnTracks } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { kilnStore } from "./kiln-state";

const ticks = [1, 24, 48, 72, 96, 120];
const framePosition = (frame: number) => `${((frame - 1) / (kilnFrameCount - 1)) * 100}%`;
const seek = (frame: number) => kilnStore.setState({ frame, playing: false });

const KilnPlayback = () => {
  const state = useExampleStore(kilnStore);

  return (
    <HStack gap="2xs">
      <IconButton aria-label="First frame" size="2xs" variant="ghost" onClick={() => seek(1)}>
        <ExampleIcon name="SkipBack" />
      </IconButton>
      <IconButton
        aria-label="Previous frame"
        size="2xs"
        variant="ghost"
        onClick={() => seek(Math.max(1, state.frame - 1))}
      >
        <ExampleIcon name="StepBack" />
      </IconButton>
      <IconButton
        aria-label={state.playing ? "Pause animation" : "Play animation"}
        aria-pressed={state.playing}
        size="xs"
        variant="solid"
        onClick={() =>
          kilnStore.setState({ playing: !state.playing, playbackStartedAt: Date.now(), frame: state.frame })
        }
      >
        <ExampleIcon name={state.playing ? "Pause" : "Play"} />
      </IconButton>
      <IconButton
        aria-label="Next frame"
        size="2xs"
        variant="ghost"
        onClick={() => seek(Math.min(kilnFrameCount, state.frame + 1))}
      >
        <ExampleIcon name="StepForward" />
      </IconButton>
      <IconButton aria-label="Last frame" size="2xs" variant="ghost" onClick={() => seek(kilnFrameCount)}>
        <ExampleIcon name="SkipForward" />
      </IconButton>
    </HStack>
  );
};

export const KilnTimeline = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(host);
  const tracks = [
    ...kilnTracks,
    ...kilnObjects.flatMap((object) =>
      state.objectStates[object.id].positionKeys?.length
        ? [
            {
              objectId: object.id,
              label: "Position",
              keys: [
                { frame: 1, position: state.objectStates[object.id].position },
                ...(state.objectStates[object.id].positionKeys ?? []),
              ].map((key) => ({ frame: key.frame, value: key.position.join(", ") })),
            },
          ]
        : [],
    ),
  ];
  const timecode = `${String(Math.floor((state.frame - 1) / kilnFrameRate)).padStart(2, "0")}:${String((state.frame - 1) % kilnFrameRate).padStart(2, "0")}`;

  return (
    <Stack h="full" gap="0" bg="bg.panel" overflow="hidden">
      <HStack px="md" h="10" flexShrink={0} borderBottomWidth="1px" borderColor="border.subtle" justify="space-between">
        <HStack gap="sm">
          <ExampleIcon name="Clapperboard" size={14} />
          <Text textStyle="paragraph/XS/semibold">Animation</Text>
          <Text color="fg.muted" textStyle="paragraph/XS/regular">
            5s loop
          </Text>
        </HStack>
        <KilnPlayback />
        <HStack gap="sm" textStyle="paragraph/XS/regular">
          <Text color="fg.muted">{kilnFrameRate} fps</Text>
          <Text fontVariantNumeric="tabular-nums" minW="10">
            {timecode}
          </Text>
        </HStack>
      </HStack>
      <HStack flex="1" minH="0" gap="0" align="stretch" overflowY="auto">
        <Stack w="44" flexShrink={0} gap="0" borderRightWidth="1px" borderColor="border.subtle">
          <HStack h="8" flexShrink={0} px="md" borderBottomWidth="1px" borderColor="border.subtle">
            <Text color="fg.muted" textStyle="label/XS">
              OBJECT / CHANNEL
            </Text>
          </HStack>
          {tracks.map((track) => {
            const object = kilnObjects.find((item) => item.id === track.objectId)!;
            return (
              <Button
                key={object.id}
                h="9"
                flexShrink={0}
                borderRadius="0"
                size="xs"
                variant={selectedId === object.id ? "subtle" : "ghost"}
                justifyContent="flex-start"
                px="md"
                aria-label={`Select ${object.name} animation`}
                aria-pressed={selectedId === object.id}
                onClick={() => host.page.updateParams({ selection: object.id })}
              >
                <ExampleIcon name={object.icon} color={`${object.tint}.300`} size={13} />
                <Text>{object.name}</Text>
                <Text ms="auto" color="fg.muted" textStyle="paragraph/XS/regular">
                  {track.label}
                </Text>
              </Button>
            );
          })}
        </Stack>
        <Box flex="1" minW="0" px="md" overflow="hidden">
          <Box position="relative" h="full">
            {ticks.map((tick) => (
              <Box
                key={tick}
                position="absolute"
                top="0"
                bottom="0"
                left={framePosition(tick)}
                borderLeftWidth="1px"
                borderColor="border.subtle"
                pointerEvents="none"
              />
            ))}
            <Box position="relative" h="8" borderBottomWidth="1px" borderColor="border.subtle">
              {ticks.map((tick) => (
                <Text
                  key={tick}
                  position="absolute"
                  top="xs"
                  left={framePosition(tick)}
                  transform="translateX(-50%)"
                  textStyle="paragraph/XS/regular"
                  color="fg.muted"
                >
                  {tick}
                </Text>
              ))}
              <Slider
                aria-label={["Animation frame"]}
                min={1}
                max={kilnFrameCount}
                step={1}
                value={[state.frame]}
                onValueChange={({ value }) => seek(value[0])}
                position="absolute"
                insetX="0"
                bottom="0"
                h="3"
              />
            </Box>
            {tracks.map((track) => {
              const object = kilnObjects.find((item) => item.id === track.objectId)!;
              const active = selectedId === object.id;
              return (
                <Box
                  key={object.id}
                  position="relative"
                  h="9"
                  bg={active ? "bg.active" : undefined}
                  borderBottomWidth="1px"
                  borderColor="border.subtle"
                >
                  <Box
                    position="absolute"
                    top="50%"
                    insetStart="0"
                    insetEnd="0"
                    h="1"
                    bg={`${object.tint}.300`}
                    opacity="0.18"
                  />
                  {track.keys.map((key) => (
                    <chakra.button
                      key={key.frame}
                      aria-label={`${object.name} keyframe ${key.frame}`}
                      title={`${track.label}: ${key.value}`}
                      position="absolute"
                      top="50%"
                      left={framePosition(key.frame)}
                      boxSize="2"
                      transform="translate(-50%, -50%) rotate(45deg)"
                      bg={`${object.tint}.300`}
                      borderWidth="1px"
                      borderColor={active ? "fg" : `${object.tint}.300`}
                      cursor="pointer"
                      _hover={{ bg: "fg" }}
                      _focusVisible={{ outline: "2px solid", outlineColor: "border.accent", outlineOffset: "2px" }}
                      onClick={() => {
                        seek(key.frame);
                        void host.page.updateParams({ selection: object.id });
                      }}
                    />
                  ))}
                </Box>
              );
            })}
            <Box
              position="absolute"
              top="0"
              bottom="0"
              left={framePosition(state.frame)}
              borderLeftWidth="1px"
              borderColor="border.accent"
              pointerEvents="none"
            >
              <Box
                transform="translateX(-50%)"
                bg="bg.accent-primary.default"
                color="fg.button.primary.default"
                px="xs"
                minW="6"
                borderBottomRadius="sm"
                textAlign="center"
                textStyle="paragraph/XS/semibold"
                fontVariantNumeric="tabular-nums"
              >
                {state.frame}
              </Box>
            </Box>
          </Box>
        </Box>
      </HStack>
      <HStack
        h="6"
        px="md"
        justify="space-between"
        borderTopWidth="1px"
        borderColor="border.subtle"
        textStyle="paragraph/XS/regular"
        color="fg.muted"
        flexShrink={0}
      >
        <Text>
          {tracks.length} animation tracks · {tracks.reduce((count, track) => count + track.keys.length, 0)} keyframes
        </Text>
        <Text>
          Frame {state.frame} / {kilnFrameCount}
        </Text>
      </HStack>
    </Stack>
  );
};
