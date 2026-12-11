import { Button, HStack, Input, Stack } from "@chakra-ui/react";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { useRef, useState } from "react";
import { ExtensionDeleteSection } from "../../extension-delete-section";
import { ExtensionExportSection } from "./extension-export-section";

export default { title: "Proposals/PS-1511 Export and rename" };

export const ExportAboveDangerZone = () => (
  <Stack gap="lg" py="lg">
    <ExtensionExportSection onExport={() => undefined} />
    <ExtensionDeleteSection scope="repo" onUninstall={() => undefined} />
  </Stack>
);

export const RenameModal = () => {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Research");
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Rename note</Button>
      <Dialog.Root open={open} onOpenChange={({ open }) => setOpen(open)} size="sm" initialFocusEl={() => input.current}>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header><Dialog.Title>Rename note</Dialog.Title></Dialog.Header>
            <Dialog.Body>
              <Input ref={input} aria-label="Name" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} />
            </Dialog.Body>
            <Dialog.Footer>
              <HStack>
                <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                <Button variant="primary" disabled={!name.trim()} onClick={() => setOpen(false)}>Save</Button>
              </HStack>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </>
  );
};
