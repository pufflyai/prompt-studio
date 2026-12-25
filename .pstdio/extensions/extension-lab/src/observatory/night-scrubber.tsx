import { Box, HStack, IconButton, Slider, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";
import { clockTime, type SkyTarget, usableAltitude } from "./data";
import { horizontal, nightHours } from "./sky";

const width = 560;
const height = 60;
const x = (hour: number) => (hour / nightHours) * width;
const y = (altitude: number) => height - (Math.max(0, altitude) / 90) * height;
const steps = Array.from({ length: 113 }, (_, index) => index / 8);

/** How high the target stands through the night. The bright part is high enough to photograph. */
const HeightCurve = ({ target }: { target: SkyTarget }) => {
  const curve = steps.map((hour) => [x(hour), y(horizontal(target, hour).altitude)] as const);
  const path = curve.map(([left, top]) => `${left.toFixed(1)},${top.toFixed(1)}`).join(" ");
  const area = `0,${height} ${path} ${width},${height}`;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Height of ${target.name} through the night`}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    >
      <clipPath id="usable">
        <rect x="0" y="0" width={width} height={y(usableAltitude)} />
      </clipPath>
      <polygon points={area} fill="currentColor" opacity="0.16" />
      <polygon points={area} fill="currentColor" opacity="0.4" clipPath="url(#usable)" />
      <polyline points={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

interface NightScrubberProps {
  target: SkyTarget;
  hour: number;
  now: number;
  playing: boolean;
  onHour(hour: number): void;
  onPlay(): void;
  onNow(): void;
}

/** The whole night as one slider. Moving it turns the sky. */
export const NightScrubber = (props: NightScrubberProps) => {
  const { target, hour, now, playing, onHour, onPlay, onNow } = props;
  const away = Math.abs(hour - now) > 0.02;
  return (
    <HStack gap="md" align="center" w="full">
      <IconButton
        aria-label={playing ? "Pause the night" : "Play the night"}
        size="sm"
        variant="outline"
        rounded="full"
        onClick={onPlay}
      >
        <ExampleIcon name={playing ? "Pause" : "Play"} />
      </IconButton>
      <Box w="16" flexShrink={0}>
        <Text fontSize="xl" fontWeight="medium" lineHeight="1.2" fontVariantNumeric="tabular-nums">
          {clockTime(hour)}
        </Text>
        <Text
          as="button"
          textStyle="label/S/regular"
          color="blue.fg"
          whiteSpace="nowrap"
          cursor="pointer"
          visibility={away ? "visible" : "hidden"}
          onClick={onNow}
        >
          Go to now
        </Text>
      </Box>
      <Box flex="1" minW="0">
        <Box position="relative" h="12" color="blue.fg">
          <HeightCurve target={target} />
          <Box
            position="absolute"
            insetY="0"
            left={`${(now / nightHours) * 100}%`}
            borderLeftWidth="1px"
            borderStyle="dashed"
            borderColor="fg.muted"
          />
          <Slider.Root
            aria-label={["Time of night"]}
            getAriaValueText={({ value }) => clockTime(value)}
            position="absolute"
            inset="0"
            min={0}
            max={nightHours}
            step={1 / 12}
            thumbAlignment="center"
            value={[hour]}
            onValueChange={({ value }) => onHour(value[0]!)}
          >
            <Slider.Control h="full" cursor="ew-resize">
              <Slider.Track h="full" bg="transparent">
                <Slider.Range bg="transparent" />
              </Slider.Track>
              <Slider.Thumb
                index={0}
                w="3px"
                h="full"
                rounded="full"
                bg="fg"
                border="0"
                boxShadow="0 0 12px currentColor"
              >
                <Slider.HiddenInput />
              </Slider.Thumb>
            </Slider.Control>
          </Slider.Root>
        </Box>
        <HStack justify="space-between" color="fg.muted" textStyle="label/S/regular" pt="2xs">
          {[0, 3.5, 7, 10.5, 14].map((tick) => (
            <span key={tick}>{clockTime(tick)}</span>
          ))}
        </HStack>
      </Box>
    </HStack>
  );
};
