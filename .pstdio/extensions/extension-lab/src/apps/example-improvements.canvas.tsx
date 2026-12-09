import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { NumberInputField, NumberInputRoot, Slider } from "@pstdio/ui";
import { useState } from "react";
import { clockTime, useBoomboxAudio } from "./boombox-audio";
import { MailComposer } from "./pigeon-composer";

export default {
  title: "Product/Extension Lab/Imported improvements",
  description: "Interactive controls ported from UI Core #2799. Local preview data only.",
};

export const ComposeMail = () => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ to: "", subject: "", body: "" });
  const [notice, setNotice] = useState("");
  return (
    <Stack p="lg">
      <Button onClick={() => setOpen(true)}>Compose</Button>
      <Text role="status">{notice}</Text>
      <MailComposer
        open={open}
        onOpenChange={setOpen}
        draft={draft}
        onDraftChange={setDraft}
        onSend={() => {
          setNotice(`Message saved for ${draft.to}`);
          setDraft({ to: "", subject: "", body: "" });
          setOpen(false);
        }}
      />
    </Stack>
  );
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

export const DecimalTransform = () => {
  const [position, setPosition] = useState(1.25);
  return (
    <Stack p="lg" maxW="60">
      <HStack>
        <Text>X</Text>
        <NumberInputRoot
          minW="0"
          flex="1"
          size="xs"
          value={String(position)}
          step={0.01}
          onValueChange={({ valueAsNumber }) => {
            if (Number.isFinite(valueAsNumber)) setPosition(valueAsNumber);
          }}
        >
          <NumberInputField aria-label="Cube position X" />
        </NumberInputRoot>
      </HStack>
      <Text>Position: {position}</Text>
    </Stack>
  );
};
