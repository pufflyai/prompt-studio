import { Box, Button, chakra, HStack, IconButton, Input, Text } from "@chakra-ui/react";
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
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)" }}>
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
    </div>
  );
};

export const KilnTimeline = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(kilnStore);
  const selectedId = usePageSelection(host);
  const timecode = `${String(Math.floor((state.frame - 1) / kilnFrameRate)).padStart(2, "0")}:${String((state.frame - 1) % kilnFrameRate).padStart(2, "0")}`;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        gap: 0,
        backgroundColor: "var(--pstdio-editor-background)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          paddingInline: "var(--pstdio-space-xl)",
          height: "calc(var(--ui-spacing) * 10)",
          flexShrink: "0",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)" }}>
          <ExampleIcon name="Clapperboard" size={14} />
          <Text textStyle="paragraph/XS/semibold">Animation</Text>
          <Text color="fg.muted" textStyle="paragraph/XS/regular">
            5s loop
          </Text>
        </div>
        <KilnPlayback />
        <HStack gap="sm" textStyle="paragraph/XS/regular">
          <p style={{ color: "var(--ui-muted-foreground)" }}>{kilnFrameRate} fps</p>
          <p style={{ fontVariantNumeric: "tabular-nums", minWidth: "calc(var(--ui-spacing) * 10)" }}>{timecode}</p>
        </HStack>
      </div>
      <div style={{ display: "flex", flex: "1", minHeight: 0, gap: 0, alignItems: "stretch" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: "calc(var(--ui-spacing) * 44)",
            flexShrink: "0",
            gap: 0,
            borderRightWidth: "1px",
            borderRightStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              height: "calc(var(--ui-spacing) * 8)",
              flexShrink: "0",
              paddingInline: "var(--pstdio-space-xl)",
              borderBottomWidth: "1px",
              borderBottomStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
            }}
          >
            <Text color="fg.muted" textStyle="label/XS">
              OBJECT / CHANNEL
            </Text>
          </div>
          {kilnTracks.map((track) => {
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
                <p>{object.name}</p>
                <Text ms="auto" color="fg.muted" textStyle="paragraph/XS/regular">
                  {track.label}
                </Text>
              </Button>
            );
          })}
        </div>
        <div style={{ flex: "1", minWidth: 0, paddingInline: "var(--pstdio-space-xl)", overflow: "hidden" }}>
          <div style={{ position: "relative", height: "100%" }}>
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
            <div
              style={{
                position: "relative",
                height: "calc(var(--ui-spacing) * 8)",
                borderBottomWidth: "1px",
                borderBottomStyle: "solid",
                borderColor: "var(--pstdio-border-subtle)",
              }}
            >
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
              <Input
                aria-label="Animation frame"
                type="range"
                min={1}
                max={kilnFrameCount}
                value={state.frame}
                onChange={(event) => seek(Number(event.target.value))}
                position="absolute"
                inset="0"
                w="full"
                h="full"
                opacity="0"
                cursor="ew-resize"
                _focusVisible={{ opacity: "0.25" }}
              />
            </div>
            {kilnTracks.map((track) => {
              const object = kilnObjects.find((item) => item.id === track.objectId)!;
              const active = selectedId === object.id;
              return (
                <div
                  key={object.id}
                  style={{
                    position: "relative",
                    height: "calc(var(--ui-spacing) * 9)",
                    backgroundColor: active ? "var(--pstdio-surface-selected)" : undefined,
                    borderBottomWidth: "1px",
                    borderBottomStyle: "solid",
                    borderColor: "var(--pstdio-border-subtle)",
                  }}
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
                </div>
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
          </div>
        </div>
      </div>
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
        <p>2 animated objects · 10 keyframes</p>
        <p>
          Frame {state.frame} / {kilnFrameCount}
        </p>
      </HStack>
    </div>
  );
};
