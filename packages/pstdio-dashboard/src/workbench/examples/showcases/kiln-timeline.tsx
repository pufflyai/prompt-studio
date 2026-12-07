import { Box, chakra, Input } from "@chakra-ui/react";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect } from "react";
import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { kilnFrameCount, kilnFrameRate, kilnTracks } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { kilnStore } from "./kiln-state";
import { usePageSelection, useShowcaseStore } from "./showcase-store";

const ticks = [1, 24, 48, 72, 96, 120];
const framePosition = (frame: number) => `${((frame - 1) / (kilnFrameCount - 1)) * 100}%`;
const seek = (frame: number) => kilnStore.setState({ frame, playing: false });

const KilnPlayback = () => {
  const state = useShowcaseStore(kilnStore);
  useEffect(() => {
    if (!state.playing) return;
    const startFrame = kilnStore.getState().frame;
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const elapsedFrames = Math.floor(((performance.now() - startedAt) / 1000) * kilnFrameRate);
      kilnStore.setState({ frame: ((startFrame - 1 + elapsedFrames) % kilnFrameCount) + 1 });
    }, 1000 / kilnFrameRate);
    return () => window.clearInterval(timer);
  }, [state.playing]);

  return (
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
      <SdkButton aria-label="First frame" data-size="xs" data-variant="ghost" onClick={() => seek(1)}>
        <WorkbenchIcon name="SkipBack" />
      </SdkButton>
      <SdkButton
        aria-label="Previous frame"
        data-size="xs"
        data-variant="ghost"
        onClick={() => seek(Math.max(1, state.frame - 1))}
      >
        <WorkbenchIcon name="StepBack" />
      </SdkButton>
      <SdkButton
        aria-label={state.playing ? "Pause animation" : "Play animation"}
        aria-pressed={state.playing}
        data-size="xs"
        data-variant="solid"
        onClick={() => kilnStore.setState({ playing: !state.playing })}
      >
        <WorkbenchIcon name={state.playing ? "Pause" : "Play"} />
      </SdkButton>
      <SdkButton
        aria-label="Next frame"
        data-size="xs"
        data-variant="ghost"
        onClick={() => seek(Math.min(kilnFrameCount, state.frame + 1))}
      >
        <WorkbenchIcon name="StepForward" />
      </SdkButton>
      <SdkButton aria-label="Last frame" data-size="xs" data-variant="ghost" onClick={() => seek(kilnFrameCount)}>
        <WorkbenchIcon name="SkipForward" />
      </SdkButton>
    </div>
  );
};

const TimelineHeader = ({ timecode }: { timecode: string }) => (
  <div
    className="dashboard-row"
    style={{
      gap: "var(--ui-spacing)",
      paddingInline: "var(--pstdio-space-xl)",
      height: "calc(var(--ui-spacing) * 10)",
      flexShrink: "0",
      borderBottomWidth: "1px",
      borderBottomStyle: "solid",
      borderColor: "var(--pstdio-border-subtle)",
      justifyContent: "space-between",
    }}
  >
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
      <WorkbenchIcon name="Clapperboard" size={14} />
      <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
        Animation
      </p>
      <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
        5s loop
      </p>
    </div>
    <KilnPlayback />
    <div className="dashboard-row dashboard-text-caption" style={{ gap: "var(--pstdio-space-lg)", fontWeight: 400 }}>
      <p style={{ color: "var(--ui-muted-foreground)" }}>{kilnFrameRate} fps</p>
      <p style={{ fontVariantNumeric: "tabular-nums", minWidth: "calc(var(--ui-spacing) * 10)" }}>{timecode}</p>
    </div>
  </div>
);

export const KilnTimeline = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const state = useShowcaseStore(kilnStore);
  const selectedId = usePageSelection(workbench);
  const timecode = `${String(Math.floor((state.frame - 1) / kilnFrameRate)).padStart(2, "0")}:${String((state.frame - 1) % kilnFrameRate).padStart(2, "0")}`;

  return (
    <div
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", backgroundColor: "var(--pstdio-editor-background)", overflow: "hidden" }}
    >
      <TimelineHeader timecode={timecode} />
      <div style={{ display: "flex", alignItems: "stretch", gap: 0, flex: "1", minHeight: 0 }}>
        <div
          className="dashboard-stack"
          style={{
            gap: 0,
            width: "calc(var(--ui-spacing) * 44)",
            flexShrink: "0",
            borderRightWidth: "1px",
            borderRightStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          <div
            className="dashboard-row"
            style={{
              gap: "var(--ui-spacing)",
              height: "calc(var(--ui-spacing) * 8)",
              flexShrink: "0",
              paddingInline: "var(--pstdio-space-xl)",
              borderBottomWidth: "1px",
              borderBottomStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
            }}
          >
            <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
              OBJECT / CHANNEL
            </p>
          </div>
          {kilnTracks.map((track) => {
            const object = kilnObjects.find((item) => item.id === track.objectId)!;
            return (
              <SdkButton
                key={object.id}
                data-size="xs"
                data-variant={selectedId === object.id ? "subtle" : "ghost"}
                aria-label={`Select ${object.name} animation`}
                aria-pressed={selectedId === object.id}
                onClick={() => workbench.pageLocations.updateParams({ selection: object.id })}
                style={{
                  height: "calc(var(--ui-spacing) * 9)",
                  flexShrink: "0",
                  borderRadius: "0",
                  justifyContent: "flex-start",
                  paddingInline: "var(--pstdio-space-xl)",
                }}
              >
                <WorkbenchIcon name={object.icon} color={`var(--pstdio-swatch-${object.tint})`} size={13} />
                <p>{object.name}</p>
                <p
                  className="dashboard-text-caption"
                  style={{ marginInlineStart: "auto", color: "var(--ui-muted-foreground)", fontWeight: 400 }}
                >
                  {track.label}
                </p>
              </SdkButton>
            );
          })}
        </div>
        <div style={{ flex: "1", minWidth: 0, paddingInline: "var(--pstdio-space-xl)", overflow: "hidden" }}>
          <div style={{ position: "relative", height: "100%" }}>
            {ticks.map((tick) => (
              <div
                key={tick}
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: framePosition(tick),
                  borderLeftWidth: "1px",
                  borderLeftStyle: "solid",
                  borderColor: "var(--pstdio-border-subtle)",
                  pointerEvents: "none",
                }}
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
                <p
                  key={tick}
                  className="dashboard-text-caption"
                  style={{
                    position: "absolute",
                    top: "var(--pstdio-space-md)",
                    left: framePosition(tick),
                    transform: "translateX(-50%)",
                    fontWeight: 400,
                    color: "var(--ui-muted-foreground)",
                  }}
                >
                  {tick}
                </p>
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
                  <div
                    style={{
                      position: "absolute",
                      top: "50%",
                      insetInlineStart: 0,
                      insetInlineEnd: 0,
                      height: "calc(var(--ui-spacing) * 1)",
                      backgroundColor: `color-mix(in srgb, var(--pstdio-swatch-${object.tint}) 65%, white)`,
                      opacity: "0.18",
                    }}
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
                        workbench.pageLocations.updateParams({ selection: object.id });
                      }}
                    />
                  ))}
                </div>
              );
            })}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: framePosition(state.frame),
                borderLeftWidth: "1px",
                borderLeftStyle: "solid",
                borderColor: "var(--ui-ring)",
                pointerEvents: "none",
              }}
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
            </div>
          </div>
        </div>
      </div>
      <div
        className="dashboard-row dashboard-text-caption"
        style={{
          gap: "var(--ui-spacing)",
          height: "calc(var(--ui-spacing) * 6)",
          paddingInline: "var(--pstdio-space-xl)",
          justifyContent: "space-between",
          borderTopWidth: "1px",
          borderTopStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          fontWeight: 400,
          color: "var(--ui-muted-foreground)",
          flexShrink: "0",
        }}
      >
        <p>2 animated objects · 10 keyframes</p>
        <p>
          Frame {state.frame} / {kilnFrameCount}
        </p>
      </div>
    </div>
  );
};
