import { Box, Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { type DocumentParticipant, DocumentParticipants } from "@/components/primitives/document-participants";
import { createExamples } from "../../create-examples";

const participants: DocumentParticipant[] = [
  { id: "alex-laptop-tab", label: "Alex", color: "blue" },
  { id: "sam-desktop-tab", label: "Sam", color: "purple" },
];
const meta = {
  component: DocumentParticipants,
} satisfies CanvasMeta<typeof DocumentParticipants>;
type Story = CanvasFrame<typeof meta>;

const Connected: Story = {
  id: "primitives-document-participants--connected",
  args: { participants, label: "Other editors" },
};
const Offline: Story = {
  id: "primitives-document-participants--offline",
  args: { participants: [], label: "Other editors" },
};
const Narrow: Story = {
  id: "primitives-document-participants--narrow",
  args: {
    participants: Array.from({ length: 12 }, (_, index) => ({
      ...participants[index % participants.length],
      id: `editor-${index}`,
      label: `Long participant name ${index + 1}`,
    })),
    label: "Other editors",
  },
  render: (args) => (
    <Box maxW="3xs">
      <DocumentParticipants {...args} />
    </Box>
  ),
};

const LeavingParticipant = () => {
  const [visible, setVisible] = useState(participants);
  return (
    <Stack gap="md">
      <DocumentParticipants participants={visible} label="Other editors" />
      <Button size="xs" onClick={() => setVisible([])}>
        Disconnect
      </Button>
    </Stack>
  );
};
const Leave: Story = {
  id: "primitives-document-participants--leave",
  render: () => <LeavingParticipant />,
};

export const DocumentParticipantsExamples = createExamples(meta, { Connected, Offline, Narrow, Leave });
