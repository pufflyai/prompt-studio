import { Button, Dialog, Field, NativeSelect } from "@chakra-ui/react";
import { Portal } from "@pstdio/ui";
import { useState } from "react";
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
  return (
    <>
      <InstructionsHeader
        t={t}
        dirty={dirty}
        onReset={onReset}
        onSave={onSave}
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
