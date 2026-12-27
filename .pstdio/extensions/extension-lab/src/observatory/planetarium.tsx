import { Box, Button, chakra, HStack, Progress, SegmentGroup, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { ExampleIcon } from "../icon";
import { hourNow, type PlannedTarget, photoCount, skyStatus, usableAltitude } from "./data";
import { createDomeScene } from "./dome/scene";
import { SkyLabels } from "./dome/sky-labels";
import { NightScrubber } from "./night-scrubber";
import { compassPoint, horizontal, nightHours } from "./sky";
import { TargetPicture } from "./target-picture";

/** Hours of night that pass in one second of play. */
const playSpeed = 0.55;

const Glass = ({ children }: { children: ReactNode }) => (
  <Box
    pointerEvents="auto"
    p="sm"
    rounded="md"
    borderWidth="1px"
    borderColor="border.subtle"
    bg="color-mix(in srgb, var(--chakra-colors-bg) 72%, transparent)"
    backdropFilter="blur(14px)"
  >
    {children}
  </Box>
);

const useNight = (targets: PlannedTarget[]) => {
  const now = hourNow(targets) ?? 6;
  const [chosen, setChosen] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const hour = chosen ?? now;
  const advance = useEffectEvent((seconds: number) => {
    const next = hour + seconds * playSpeed;
    setChosen(next >= nightHours ? 0 : next);
  });
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let request = window.requestAnimationFrame(function step(time) {
      advance(Math.max(0, time - last) / 1000);
      last = time;
      request = window.requestAnimationFrame(step);
    });
    return () => window.cancelAnimationFrame(request);
  }, [playing]);
  return {
    now,
    hour,
    playing,
    play: () => setPlaying(!playing),
    choose(next: number) {
      setPlaying(false);
      setChosen(next);
    },
    reset() {
      setPlaying(false);
      setChosen(undefined);
    },
  };
};

const TargetTitle = ({ target, hour }: { target: PlannedTarget; hour: number }) => {
  const { altitude, azimuth } = horizontal(target, hour);
  return (
    <Stack gap="2xs" maxW="md" textShadow="0 1px 12px black">
      <Text color="blue.fg" textStyle="label/M/regular">
        {target.kind} in {target.constellation}
      </Text>
      <Text as="h1" fontSize="3xl" fontWeight="semibold" lineHeight="1.15">
        {target.name}
      </Text>
      <Text>{target.about}</Text>
      <Text color="fg.muted" fontVariantNumeric="tabular-nums">
        {altitude > 0
          ? `${Math.round(altitude)}° up in the ${compassPoint(azimuth)}. ${skyStatus(target, hour)}.`
          : `Below the horizon. ${skyStatus(target, hour)}.`}
      </Text>
    </Stack>
  );
};

interface CameraCardProps {
  target: PlannedTarget;
  low: boolean;
  onCapture(): void;
  onStart(): void;
}

/** What the photos taken so far add up to, developing with every new one. */
const CameraCard = ({ target, low, onCapture, onStart }: CameraCardProps) => {
  const imaging = target.status === "imaging";
  const done = target.frames >= target.goal;
  return (
    <Glass>
      <Stack gap="sm" w="44">
        <Box position="relative" overflow="hidden" rounded="sm">
          <TargetPicture target={target} size={352} />
          <Box
            key={target.frames}
            position="absolute"
            inset="0"
            bg="white"
            opacity="0"
            pointerEvents="none"
            animation={target.frames ? "fade-out 600ms ease-out" : undefined}
          />
        </Box>
        <Progress.Root value={(target.frames / target.goal) * 100} size="xs" colorPalette={done ? "green" : "blue"}>
          <Progress.Label textStyle="label/S/regular" color="fg.muted">
            {photoCount(target)}
          </Progress.Label>
          <Progress.Track mt="2xs">
            <Progress.Range />
          </Progress.Track>
        </Progress.Root>
        {imaging ? (
          <Button size="sm" disabled={low || done} onClick={onCapture}>
            <ExampleIcon name="Camera" /> Take photo
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={low || done} onClick={onStart}>
            <ExampleIcon name={done ? "Check" : "Telescope"} /> {done ? "Finished" : "Photograph this"}
          </Button>
        )}
      </Stack>
    </Glass>
  );
};

interface PlanetariumProps {
  targets: PlannedTarget[];
  selectedId?: string;
  onSelect(target: PlannedTarget): void;
  onCapture(target: PlannedTarget): Promise<void>;
  onStart(target: PlannedTarget): Promise<void>;
}

const places = [
  { value: "hill", label: "From the hill" },
  { value: "dome", label: "Inside the dome" },
];

/** The night sky above the observatory. The dome turns to whatever is selected, and time turns the sky. */
export const Planetarium = (props: PlanetariumProps) => {
  const { targets, onSelect, onCapture, onStart } = props;
  const imaging = targets.find((target) => target.status === "imaging");
  const target = targets.find(({ id }) => id === props.selectedId) ?? imaging ?? targets[0]!;
  const night = useNight(targets);
  const [place, setPlace] = useState("hill");
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createDomeScene>>(undefined);
  const [failure, setFailure] = useState("");
  const state = { targets, selectedId: target.id, hour: night.hour, inside: place === "dome" };
  const build = useEffectEvent(() => createDomeScene(canvas.current!, overlay.current!, state));
  useEffect(() => {
    try {
      scene.current = build();
    } catch (error) {
      setFailure(String(error));
      return;
    }
    return () => {
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, []);
  // Runs after every render: the scene compares nothing and only eases towards the last state it was given.
  useEffect(() => scene.current?.set(state));
  const low = horizontal(target, night.hour).altitude < usableAltitude;
  return (
    <Box position="relative" h="full" overflow="hidden" bg="bg">
      <chakra.canvas
        ref={canvas}
        display="block"
        w="full"
        h="full"
        tabIndex={0}
        cursor="grab"
        touchAction="none"
        _active={{ cursor: "grabbing" }}
        role="img"
        aria-label="The night sky above the observatory. Drag or use the arrow keys to look around."
      />
      <Box ref={overlay} position="absolute" inset="0" overflow="hidden" pointerEvents="none">
        <SkyLabels targets={targets} selectedId={target.id} onSelect={onSelect} />
      </Box>
      <Box
        position="absolute"
        inset="0"
        p="lg"
        display="flex"
        flexDirection="column"
        justifyContent="space-between"
        gap="md"
        pointerEvents="none"
      >
        <HStack justify="space-between" align="start" gap="lg">
          <TargetTitle target={target} hour={night.hour} />
          <SegmentGroup.Root
            size="sm"
            pointerEvents="auto"
            flexShrink={0}
            value={place}
            onValueChange={({ value }) => value && setPlace(value)}
          >
            <SegmentGroup.Indicator />
            <SegmentGroup.Items items={places} />
          </SegmentGroup.Root>
        </HStack>
        {failure ? (
          <Text role="alert" pointerEvents="auto">
            The 3D view could not start. {failure}
          </Text>
        ) : null}
        <HStack align="end" gap="md">
          <Box flex="1" minW="0">
            <Glass>
              <NightScrubber
                target={target}
                hour={night.hour}
                now={night.now}
                playing={night.playing}
                onHour={night.choose}
                onPlay={night.play}
                onNow={night.reset}
              />
            </Glass>
          </Box>
          <Box hideBelow="md">
            <CameraCard
              target={target}
              low={low}
              onCapture={() => {
                scene.current?.flash();
                void onCapture(target);
              }}
              onStart={() => void onStart(target)}
            />
          </Box>
        </HStack>
      </Box>
    </Box>
  );
};
