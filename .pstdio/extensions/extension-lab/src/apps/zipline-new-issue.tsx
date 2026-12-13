import { Button, Field, HStack, IconButton, Input, Portal, Stack } from "@chakra-ui/react";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { AlertMessage, ScopedDialog } from "@pstdio/ui";
import { useRef, useState } from "react";
import { ExampleIcon } from "../icon";
import type { ExampleHost } from "../view-context";
import type { ziplineCommands } from "../zipline-commands";
import { openZiplineIssue } from "./zipline-issues";

interface NewIssueDialogProps {
  host: ExampleHost;
  open: boolean;
  onOpenChange(open: boolean): void;
}

export const NewIssueDialog = (props: NewIssueDialogProps) => {
  const { host, open, onOpenChange } = props;
  const input = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const create = async () => {
    if (creating) return;
    setCreating(true);
    setError(undefined);
    try {
      const issue = await createWebviewClient<typeof ziplineCommands>(host.bridge).commands["zipline.issues.create"]({
        title,
      });
      setTitle("");
      onOpenChange(false);
      await openZiplineIssue(host, issue.id);
    } catch (error) {
      setError(String(error));
    } finally {
      setCreating(false);
    }
  };
  return (
    <ScopedDialog.Root open={open} initialFocusEl={() => input.current} onOpenChange={({ open }) => onOpenChange(open)}>
      <Portal>
        <ScopedDialog.Backdrop />
        <ScopedDialog.Positioner>
          <ScopedDialog.Content maxW="md" m="md">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (title.trim()) void create();
              }}
            >
              <ScopedDialog.Header>
                <HStack justify="space-between" w="full">
                  <ScopedDialog.Title>New issue</ScopedDialog.Title>
                  <IconButton
                    type="button"
                    aria-label="Close"
                    size="xs"
                    variant="ghost"
                    onClick={() => onOpenChange(false)}
                  >
                    <ExampleIcon name="X" />
                  </IconButton>
                </HStack>
              </ScopedDialog.Header>
              <ScopedDialog.Body>
                <Stack gap="md">
                  <Field.Root required>
                    <Field.Label>Title</Field.Label>
                    <Input ref={input} required value={title} onChange={(event) => setTitle(event.target.value)} />
                  </Field.Root>
                  {error ? <AlertMessage status="error" title={error} /> : null}
                </Stack>
              </ScopedDialog.Body>
              <ScopedDialog.Footer>
                <Button type="submit" loading={creating} disabled={!title.trim()}>
                  Create issue
                </Button>
              </ScopedDialog.Footer>
            </form>
          </ScopedDialog.Content>
        </ScopedDialog.Positioner>
      </Portal>
    </ScopedDialog.Root>
  );
};
