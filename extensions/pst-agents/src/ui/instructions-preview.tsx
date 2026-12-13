import { Button, Dialog, Field, NativeSelect, Stack } from "@chakra-ui/react";
import { Portal } from "@pstdio/ui";
import { useState } from "react";
import { ChannelDialog, ChannelList, type ChannelRow } from "./channel-dialog";
import { InstructionsHeader } from "./settings-view";
import type { Translate } from "./shared";

const options = {
  "Harness and model": ["Codex · Default", "OpenCode · Default"],
  Workspace: ["Project", "Worktree"],
};
type Configuration = Record<keyof typeof options, string>;

interface PreviewHeaderProps {
  t: Translate;
  dirty: boolean;
  onReset(): void;
  onSave(): void;
}

export function PreviewHeader({ t, dirty, onReset, onSave }: PreviewHeaderProps) {
  const [config, setConfig] = useState<Configuration>({ "Harness and model": "Codex · Default", Workspace: "Project" });
  const [draft, setDraft] = useState<Configuration>();
  const [items, setItems] = useState<ChannelRow[]>(() =>
    ["design-review", "releases"].map((label, index) => ({
      id: JSON.stringify(["demo", "Project", label]),
      appId: "demo",
      teamId: "Project",
      channelId: label,
      label,
      provider: "Playground",
      enabled: index === 0,
      revision: "preview",
      stale: false,
    })),
  );
  const invalidate = () => setItems((rows) => rows.map((row) => ({ ...row, stale: row.enabled })));
  const channels = (
    <ChannelDialog t={t}>
      <ChannelList
        t={t}
        dirty={dirty}
        data={{ context: "preview", items, unavailable: false }}
        onSave={async (channel, enabled) => {
          const updated = { ...channel, enabled, stale: false };
          setItems((rows) =>
            rows.some(({ id }) => id === channel.id)
              ? rows.map((row) => (row.id === channel.id ? updated : row))
              : [...rows, updated],
          );
        }}
      />
    </ChannelDialog>
  );

  return (
    <>
      <InstructionsHeader
        t={t}
        dirty={dirty}
        onReset={onReset}
        onSave={() => {
          onSave();
          invalidate();
        }}
        channels={channels}
        onConfiguration={() => setDraft(config)}
      />
      <Dialog.Root open={!!draft} placement="center" onOpenChange={({ open }) => !open && setDraft(undefined)}>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner p="sm">
            <Dialog.Content maxW="md">
              <Dialog.Header>
                <Dialog.Title>Agent configuration</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="md">
                  {(Object.keys(options) as Array<keyof Configuration>).map((name) => (
                    <Field.Root key={name}>
                      <Field.Label>{name}</Field.Label>
                      <NativeSelect.Root size="sm">
                        <NativeSelect.Field
                          value={(draft ?? config)[name]}
                          onChange={(event) => setDraft({ ...(draft ?? config), [name]: event.target.value })}
                        >
                          {options[name].map((item) => <option key={item}>{item}</option>)}
                        </NativeSelect.Field>
                        <NativeSelect.Indicator />
                      </NativeSelect.Root>
                    </Field.Root>
                  ))}
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" onClick={() => setDraft(undefined)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={!draft || draft === config}
                  onClick={() => {
                    if (!draft) return;
                    setConfig(draft);
                    invalidate();
                    setDraft(undefined);
                  }}
                >
                  Apply
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}
