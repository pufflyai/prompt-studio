import { Button, Dialog, Field, NativeSelect } from "@chakra-ui/react";
import { Portal } from "@pstdio/ui";
import { useState } from "react";
import { ChannelDialog, ChannelList, type ChannelRow } from "./channel-dialog";
import { InstructionsHeader } from "./settings-view";
import type { Translate } from "./shared";

interface PreviewHeaderProps {
  t: Translate;
  dirty: boolean;
  onReset(): void;
  onSave(): void;
}

export function PreviewHeader({ t, dirty, onReset, onSave }: PreviewHeaderProps) {
  const [config, setConfig] = useState("Codex · Default");
  const [draft, setDraft] = useState<string>();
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
        agentId="project-agent"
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
                <Dialog.Title>Supervisor configuration</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Field.Root>
                  <Field.Label>Harness and model</Field.Label>
                  <NativeSelect.Root size="sm">
                    <NativeSelect.Field value={draft ?? config} onChange={(event) => setDraft(event.target.value)}>
                      <option>Codex · Default</option>
                      <option>OpenCode · Default</option>
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                </Field.Root>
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
