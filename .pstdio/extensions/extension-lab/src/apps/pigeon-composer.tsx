import { Button, Field, HStack, IconButton, Input, Portal, Stack, Textarea } from "@chakra-ui/react";
import { ScopedDialog } from "@pstdio/ui";
import { useRef } from "react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { pigeonReader } from "../pigeon-refs";
import type { ExampleHost } from "../view-context";
import { pigeonStore } from "./pigeon-state";

export const Composer = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(pigeonStore);
  return (
    <MailComposer
      open={state.composing}
      draft={state.draft}
      onOpenChange={(open) => pigeonStore.setState({ composing: open })}
      onDraftChange={(draft) => pigeonStore.setState({ draft })}
      onSend={async () => {
        const draft = pigeonStore.getState().draft;
        const id = crypto.randomUUID();
        await pigeonStore.setState((state) => ({
          ...state,
          sent: [{ id, to: draft.to.trim(), subject: draft.subject.trim(), body: draft.body.trim() }, ...state.sent],
          composing: false,
          draft: { to: "", subject: "", body: "" },
          folder: "Sent",
          query: "",
        }));
        await host.page.updateParams({ selection: id });
        await host.navigate({ kind: "panel", panel: pigeonReader });
      }}
    />
  );
};

interface MailComposerProps {
  open: boolean;
  draft: { to: string; subject: string; body: string };
  onOpenChange(open: boolean): void;
  onDraftChange(draft: MailComposerProps["draft"]): void;
  onSend(): void | Promise<void>;
}

export const MailComposer = (props: MailComposerProps) => {
  const { open, draft, onOpenChange, onDraftChange, onSend } = props;
  const to = useRef<HTMLInputElement>(null);
  const close = () => onOpenChange(false);
  const update = (field: keyof typeof draft, value: string) => onDraftChange({ ...draft, [field]: value });
  return (
    <ScopedDialog.Root open={open} initialFocusEl={() => to.current} onOpenChange={({ open }) => onOpenChange(open)}>
      <Portal>
        <ScopedDialog.Backdrop />
        <ScopedDialog.Positioner>
          <ScopedDialog.Content maxW="xl" maxH="90dvh" overflowY="auto" m="md">
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!draft.to.trim() || !draft.subject.trim() || !draft.body.trim()) return;
                await onSend();
              }}
            >
              <ScopedDialog.Header>
                <HStack justify="space-between" w="full">
                  <ScopedDialog.Title>New message</ScopedDialog.Title>
                  <IconButton type="button" aria-label="Close composer" size="xs" variant="ghost" onClick={close}>
                    <ExampleIcon name="X" />
                  </IconButton>
                </HStack>
              </ScopedDialog.Header>
              <ScopedDialog.Body>
                <Stack gap="md">
                  <Field.Root required>
                    <Field.Label>To</Field.Label>
                    <Input
                      ref={to}
                      type="email"
                      required
                      placeholder="name@example.com"
                      value={draft.to}
                      onChange={(event) => update("to", event.target.value)}
                    />
                  </Field.Root>
                  <Field.Root required>
                    <Field.Label>Subject</Field.Label>
                    <Input required value={draft.subject} onChange={(event) => update("subject", event.target.value)} />
                  </Field.Root>
                  <Field.Root required>
                    <Field.Label>Message</Field.Label>
                    <Textarea
                      required
                      minH="48"
                      value={draft.body}
                      onChange={(event) => update("body", event.target.value)}
                    />
                  </Field.Root>
                </Stack>
              </ScopedDialog.Body>
              <ScopedDialog.Footer>
                <Button type="button" variant="ghost" onClick={close}>
                  Keep draft
                </Button>
                <Button type="submit" disabled={!draft.to.trim() || !draft.subject.trim() || !draft.body.trim()}>
                  <ExampleIcon name="Send" /> Send message
                </Button>
              </ScopedDialog.Footer>
            </form>
          </ScopedDialog.Content>
        </ScopedDialog.Positioner>
      </Portal>
    </ScopedDialog.Root>
  );
};
