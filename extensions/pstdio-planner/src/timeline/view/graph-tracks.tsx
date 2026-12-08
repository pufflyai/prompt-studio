// Label tag groups above the graph and draw their separators and collapsed columns.
import { Box, Flex, IconButton, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { ChevronsLeftRight, ChevronsRightLeft } from "lucide-react";
import type { Track } from "../model/tracks";
import { gutterWidth, padding, type TrackBox, trackGap, trackHeaderHeight } from "./graph-geometry";
import { graphLayers } from "./graph-layers";

interface TrackHeaderProps {
  tracks: Track[];
  boxes: TrackBox[];
  width: number;
  collapsed: ReadonlySet<string>;
  onToggle: (trackId: string) => void;
}

// Each name stays at the visible edge of its track until the next track reaches it.
export function TrackHeader(props: TrackHeaderProps) {
  const { tracks, boxes, width, collapsed, onToggle } = props;
  return (
    <Box position="sticky" top="0" zIndex={graphLayers.tracks} w={`${width}px`} h={`${trackHeaderHeight}px`} bg="bg">
      <Box position="sticky" left="0" zIndex="1" w={`${gutterWidth}px`} h="full" bg="bg" />
      {tracks.map((track, index) =>
        collapsed.has(track.id) ? (
          <Flex
            key={track.id}
            position="absolute"
            left={`${boxes[index].x}px`}
            w={`${boxes[index].width}px`}
            top="4px"
            justify="center"
          >
            <Tooltip content={`Expand ${track.label}`}>
              <IconButton
                size="2xs"
                variant="ghost"
                color="fg.subtle"
                aria-label={`Expand ${track.label}`}
                onClick={() => onToggle(track.id)}
              >
                <ChevronsLeftRight size={12} />
              </IconButton>
            </Tooltip>
          </Flex>
        ) : null,
      )}
      {tracks.map((track, index) => {
        if (collapsed.has(track.id)) {
          return null;
        }

        return (
          <Flex
            key={track.id}
            position="absolute"
            left={`${boxes[index].x}px`}
            w={`${boxes[index].width}px`}
            top="4px"
            role="group"
            aria-label={`${track.label} track header`}
          >
            <Flex position="sticky" left={`${gutterWidth}px`} align="center" gap="2xs" minW="0" maxW="full">
              <Text textStyle="label/S/medium" color="fg.muted" truncate minW="0" px="2xs">
                {track.label}
              </Text>
              <Tooltip content={`Collapse ${track.label}`}>
                <IconButton
                  size="2xs"
                  variant="ghost"
                  color="fg.subtle"
                  flexShrink="0"
                  aria-label={`Collapse ${track.label}`}
                  onClick={() => onToggle(track.id)}
                >
                  <ChevronsRightLeft size={12} />
                </IconButton>
              </Tooltip>
            </Flex>
          </Flex>
        );
      })}
    </Box>
  );
}

// Separators divide the expanded tracks; collapsed tracks already have shaded columns.
export function TrackLines(props: { boxes: TrackBox[]; height: number; contentLeft: number }) {
  const { boxes, height, contentLeft } = props;
  return boxes
    .filter((box) => box.x > contentLeft)
    .sort((a, b) => a.x - b.x)
    .slice(1)
    .map((box) => (
      <Box
        key={box.x}
        position="absolute"
        top="0"
        left={`${box.x - trackGap / 2}px`}
        h={`${height}px`}
        borderLeftWidth="1px"
        borderStyle="dashed"
        borderColor="border.subtle"
      />
    ));
}

interface CollapsedColumnsProps {
  tracks: Track[];
  boxes: TrackBox[];
  height: number;
  collapsed: ReadonlySet<string>;
}

// Collapsed tracks move with the canvas; vertical names stay visible while panning down.
export function CollapsedColumns(props: CollapsedColumnsProps) {
  const { tracks, boxes, height, collapsed } = props;
  return tracks.map((track, index) =>
    collapsed.has(track.id) ? (
      <Flex
        key={track.id}
        position="absolute"
        top="0"
        left={`${boxes[index].x}px`}
        w={`${boxes[index].width}px`}
        h={`${height}px`}
        direction="column"
        zIndex="1"
        bg="bg.subtle"
        pointerEvents="none"
      >
        <Text
          position="sticky"
          top={`${trackHeaderHeight + padding}px`}
          mt={`${padding}px`}
          alignSelf="center"
          writingMode="vertical-rl"
          textStyle="label/S/medium"
          color="fg.muted"
          whiteSpace="nowrap"
        >
          {track.label}
        </Text>
      </Flex>
    ) : null,
  );
}
