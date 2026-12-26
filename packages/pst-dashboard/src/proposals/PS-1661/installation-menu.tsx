import { Button, Dialog, Icon, IconButton, Portal } from "@chakra-ui/react";
import { ResourceActionMenu } from "@pstdio/ui";
import { Download, Ellipsis, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

export const InstallationMenu = (props: { enabled: boolean; onRemove: () => void }) => {
  const { enabled, onRemove } = props;
  const [dialog, setDialog] = useState({ open: false, deleting: false });
  const { open, deleting } = dialog;
  const removing = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const projectHint = enabled
    ? "To stop using it here, turn it off in this project instead."
    : "Project Planner is already off in this project.";
  const close = () => setDialog({ ...dialog, open: false });
  return (
    <>
      <ResourceActionMenu
        positioning={{ placement: "bottom-end" }}
        actions={[
          {
            key: "export",
            label: "Export as ZIP",
            icon: <Download />,
            onClick: () => setDialog({ open: true, deleting: false }),
          },
          {
            key: "delete",
            label: "Delete extension…",
            icon: <Icon as={Trash2} color="fg.error" />,
            separatorBefore: true,
            onClick: () => setDialog({ open: true, deleting: true }),
          },
        ]}
      >
        <IconButton
          ref={trigger}
          aria-label="Manage installation"
          title="Manage installation"
          variant="outline"
          size="sm"
        >
          <Ellipsis />
        </IconButton>
      </ResourceActionMenu>
      <Dialog.Root
        placement="center"
        size="sm"
        open={open}
        onOpenChange={(event) => {
          if (!event.open) close();
        }}
        initialFocusEl={() => cancel.current}
        finalFocusEl={() => trigger.current}
        onExitComplete={() => {
          if (removing.current) onRemove();
        }}
        closeOnInteractOutside={!deleting}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>
                  {deleting ? "Delete Project Planner from all projects?" : "Export Project Planner as ZIP"}
                </Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                {deleting
                  ? `This deletes the extension files for every project on this device. ${projectHint}`
                  : "Export simulated. No file was downloaded."}
              </Dialog.Body>
              <Dialog.Footer>
                <Button ref={cancel} size="sm" variant={deleting ? "ghost" : "outline"} onClick={close}>
                  {deleting ? "Cancel" : "Done"}
                </Button>
                {deleting && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      removing.current = true;
                      close();
                    }}
                  >
                    Delete extension
                  </Button>
                )}
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
};
