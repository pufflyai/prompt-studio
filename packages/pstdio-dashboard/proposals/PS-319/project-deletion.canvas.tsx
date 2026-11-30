import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Checkbox, DeleteConfirmationModal, Radio, RadioGroup, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useState } from "react";

type ProjectState = "local" | "synced" | "offline";
type DeletionScope = "" | "device" | "cloud-and-device";

interface ProjectDeletionPreviewProps {
  projectState: ProjectState;
}

const ProjectDeletionPreview = ({ projectState }: ProjectDeletionPreviewProps) => {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<DeletionScope>("");
  const [discard, setDiscard] = useState(false);
  const [reconnected, setReconnected] = useState(false);
  const [removed, setRemoved] = useState<DeletionScope>("");
  const local = projectState === "local";
  const offline = projectState === "offline" && !reconnected;
  const deleteCloud = scope === "cloud-and-device";
  const needsDiscard = offline && scope === "device";
  const needsConnection = offline && deleteCloud;
  const confirmationText = deleteCloud ? "Delete from Cloud and this device" : "Delete local project";

  const openConfirmation = () => {
    setScope("");
    setDiscard(false);
    setOpen(true);
  };

  return (
    <Stack p="lg" gap="md" maxW="3xl" mx="auto">
      <SimpleCard variant="destructive">
        <SimpleCardBody>
          <HStack justify="space-between" align="center" gap="md" flexWrap="wrap">
            <Stack gap="xs">
              <Text textStyle="label/M/medium" color="fg.error">
                Delete project
              </Text>
              <Text color="fg.muted">Choose where to remove this project.</Text>
            </Stack>
            <Button size="sm" variant="destructive" onClick={openConfirmation}>
              Delete project
            </Button>
          </HStack>
        </SimpleCardBody>
      </SimpleCard>
      {removed && (
        <Text role="status">
          {removed === "cloud-and-device" ? "Deleted from Cloud and this device." : "Project removed from this device."}
        </Text>
      )}
      <DeleteConfirmationModal
        open={open}
        onClose={() => setOpen(false)}
        onDelete={() => setRemoved(local ? "device" : scope)}
        headline="Delete project?"
        notificationText="Your source folder stays on this device."
        buttonText={local ? "Delete project" : confirmationText}
        confirmDisabled={!local && (!scope || needsConnection || (needsDiscard && !discard))}
      >
        {!local && (
          <RadioGroup
            aria-label="What to delete"
            value={scope}
            onValueChange={({ value }) => {
              setScope(value === "cloud-and-device" ? "cloud-and-device" : "device");
              setDiscard(false);
            }}
            display="flex"
            flexDirection="column"
            gap="md"
          >
            <Radio value="device" alignItems="start">
              <Text as="span" display="block" textStyle="label/M/medium">
                Delete local project
              </Text>
              <Text as="span" display="block" color="fg.muted">
                Remove this device’s copy. Keep the Cloud project.
              </Text>
            </Radio>
            <Radio value="cloud-and-device" alignItems="start">
              <Text as="span" display="block" textStyle="label/M/medium">
                Delete from Cloud and this device
              </Text>
              <Text as="span" display="block" color="fg.muted">
                Permanently remove Cloud data and this device’s copy. Copies on other devices become local projects.
              </Text>
            </Radio>
          </RadioGroup>
        )}
        {needsDiscard && (
          <Checkbox checked={discard} onCheckedChange={({ checked }) => setDiscard(checked === true)}>
            Discard changes that may not have uploaded
          </Checkbox>
        )}
        {needsConnection && (
          <Stack gap="sm" align="start">
            <Text color="fg.muted">Connect to Cloud to verify access before deleting the Cloud project.</Text>
            <Button size="sm" variant="outline" onClick={() => setReconnected(true)}>
              Connect to Cloud
            </Button>
          </Stack>
        )}
      </DeleteConfirmationModal>
    </Stack>
  );
};

const meta = {
  title: "Proposals/PS-319 Choose what Delete project removes",
  component: ProjectDeletionPreview,
  args: { projectState: "synced" },
} satisfies CanvasMeta<typeof ProjectDeletionPreview>;

export default meta;

export const DeleteProject: CanvasFrame<typeof meta> = {
  name: "Delete project confirmation",
  description:
    "Open Delete project and choose the deletion scope. Use Project state to check offline and local behavior.",
  controls: {
    projectState: {
      type: "select",
      label: "Project state",
      options: [
        { value: "synced", label: "Synced with Cloud" },
        { value: "offline", label: "Cloud unavailable" },
        { value: "local", label: "Local-only project" },
      ],
    },
  },
};
