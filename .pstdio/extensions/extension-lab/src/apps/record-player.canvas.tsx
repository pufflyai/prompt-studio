import { Button, Stack, Text } from "@chakra-ui/react";
import { Slider } from "@pstdio/ui";
import { useState } from "react";
import { clockTime, useBoomboxAudio } from "./boombox-audio";

export default {
  title: "Extensions/Extension Lab/Record player",
  description: "Boombox's synthesized audio with play and seek. Local preview data only.",
};

export const RecordPlayer = () => {
  const [playing, setPlaying] = useState(false);
  const player = useBoomboxAudio(
    "paper-moon",
    0,
    playing,
    () => setPlaying(false),
    () => setPlaying(false),
  );
  return (
    <Stack p="lg">
      <Button
        onClick={() => {
          player.enable();
          setPlaying(!playing);
        }}
      >
        {playing ? "Pause" : "Play"}
      </Button>
      <Slider
        aria-label={["Playback position"]}
        min={0}
        max={player.duration - 1}
        step={1}
        value={[player.elapsed]}
        onValueChange={({ value }) => player.seek(value[0])}
      />
      <Text>
        {clockTime(player.elapsed)} / {clockTime(player.duration)}
      </Text>
      <Text role="status">{player.error}</Text>
    </Stack>
  );
};
