import { Button, Dialog, Field, IconButton, Input, Portal, Stack, Textarea } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { History, PanelsTopLeft, Plus } from "lucide-react";
import { useState } from "react";

interface Props {
  busy: boolean;
  submit: (title: string, description: string) => void;
  revisit: () => void;
  hasDecisions: boolean;
  example?: () => void;
  draft: { title: string; details: string };
  write: (draft: Props["draft"]) => void;
}
export function IdeaActions({ busy, submit, revisit, hasDecisions, example, draft, write }: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <Dialog.Root open={open} onOpenChange={(e) => show(e.open)} size="md">
        <Tooltip content="Suggest an idea">
          <Dialog.Trigger asChild>
            <IconButton variant="outline" aria-label="Suggest an idea" size="xs">
              <Plus />
            </IconButton>
          </Dialog.Trigger>
        </Tooltip>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Suggest an idea</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="md">
                  <Field.Root>
                    <Field.Label>Title</Field.Label>
                    <Input
                      size="sm"
                      autoFocus
                      maxLength={4000}
                      value={draft.title}
                      onChange={(e) => write({ ...draft, title: e.target.value })}
                    />
                  </Field.Root>
                  <Field.Root>
                    <Field.Label>Context</Field.Label>
                    <Textarea
                      size="sm"
                      rows={5}
                      value={draft.details}
                      maxLength={4000}
                      onChange={(e) => write({ ...draft, details: e.target.value })}
                    />
                  </Field.Root>
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" onClick={() => show(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={busy || !draft.title.trim()}
                  onClick={() => {
                    show(false);
                    submit(draft.title, draft.details);
                  }}
                >
                  Save draft
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
      <Button size="xs" variant="ghost" disabled={!hasDecisions} onClick={revisit}>
        <History />
        Revisit old decisions
      </Button>
      {example && (
        <Tooltip content="Try the tabs example">
          <IconButton variant="ghost" size="xs" disabled={busy} aria-label="Try the tabs example" onClick={example}>
            <PanelsTopLeft />
          </IconButton>
        </Tooltip>
      )}
    </>
  );
}
