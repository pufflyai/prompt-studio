import { Button, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { useState } from "react";
import { DeleteConfirmationModal } from "@/components/overlays/delete-confirmation-modal";
import { Checkbox } from "@/components/primitives/checkbox";

type StoryFn = () => ReactNode;
const meta = {
  title: "UI V1/Design system/Components/Overlays/Delete confirmation modal",
  component: DeleteConfirmationModal,
  decorators: [
    (Story: StoryFn) => (
      <div style={{ minHeight: "320px", padding: "var(--pstdio-space-lg)", background: "var(--ui-background)" }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
export const Default = {
  id: "components-overlays-delete-confirmation-modal--default",
  render: () => {
    const [isOpen, setIsOpen] = useState(true);
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          Use the button below to reopen the confirmation modal after closing it.
        </Text>
        <Button size="sm" variant="outline" onClick={() => setIsOpen(true)}>
          Open confirmation modal
        </Button>
        <DeleteConfirmationModal
          open={isOpen}
          onClose={() => setIsOpen(false)}
          onDelete={() => setIsOpen(false)}
          headline="Delete pipeline?"
          notificationText="Deleting this pipeline will remove all versions. This action cannot be undone."
          buttonText="Delete pipeline"
        />
      </div>
    );
  },
};
export const WithOptInCheckbox = {
  id: "components-overlays-delete-confirmation-modal--with-opt-in-checkbox",
  render: () => {
    const [isOpen, setIsOpen] = useState(true);
    const [deleteData, setDeleteData] = useState(false);
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <Button size="sm" variant="outline" onClick={() => setIsOpen(true)}>
          Open confirmation modal
        </Button>
        <DeleteConfirmationModal
          open={isOpen}
          onClose={() => {
            setIsOpen(false);
            setDeleteData(false);
          }}
          onDelete={() => setIsOpen(false)}
          headline="Uninstall extension?"
          notificationText='This removes "Planner" and deletes its installed files. Its stored data is kept so reinstalling restores it.'
          buttonText="Uninstall"
        >
          <Checkbox checked={deleteData} onCheckedChange={(details) => setDeleteData(details.checked === true)}>
            Also delete this extension's data (cannot be undone)
          </Checkbox>
        </DeleteConfirmationModal>
      </div>
    );
  },
};
