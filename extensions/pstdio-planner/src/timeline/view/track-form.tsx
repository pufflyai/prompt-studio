// Create a product feature track directly from the timeline.
import { Button, chakra, Input, Stack, Text } from "@chakra-ui/react";
import { handleDialogAcceptShortcut } from "@pstdio/ui";
import { useState } from "react";
import type { PlanClient } from "./use-plan";

interface TrackFormProps {
  client: PlanClient;
  track?: { id: string; name: string };
  onDone: () => void;
}

export function TrackForm(props: TrackFormProps) {
  const { client, track, onDone } = props;
  const [name, setName] = useState(track?.name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      if (!track) await client.commands["timeline.track.create"]({ name });
      else if (name.trim() !== track.name) await client.commands["timeline.track.rename"]({ track: track.id, name });
      onDone();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <chakra.form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDownCapture={(event) => {
        const form = event.currentTarget;
        handleDialogAcceptShortcut(event, () => form.requestSubmit(), Boolean(name.trim()) && !saving);
      }}
    >
      <Stack gap="sm">
        <chakra.label htmlFor="track-name">Feature track name</chakra.label>
        <Input
          autoFocus
          id="track-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Catalogue auditing"
        />
        {error ? (
          <Text role="alert" color="fg.error">
            {error}
          </Text>
        ) : null}
        <Button type="submit" disabled={!name.trim() || saving} loading={saving}>
          {track ? "Save track" : "Create track"}
        </Button>
      </Stack>
    </chakra.form>
  );
}
