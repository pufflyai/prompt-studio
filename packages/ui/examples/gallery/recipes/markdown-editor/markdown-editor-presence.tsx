import { Box, Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import { DocumentParticipants } from "@/components/primitives/document-participants";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import type { MarkdownCollaboration } from "@/components/rich-text/markdown-editor/plugins/markdown-collaboration-plugin";
import { createExamples } from "../../create-examples";

const body = "First **shared** paragraph with a flag 🇸🇪.\n\nSecond paragraph stays in place.";
const frontmatter = "---\ntitle: Shared plan\n---\n\n";
const participant = { id: "alex-laptop", label: "Alex", color: "blue" as const };

const PresenceScene = (props: { long?: boolean; narrow?: boolean }) => {
  const { long = false, narrow = false } = props;
  const [document] = useState(() => {
    const document = new Y.Doc();
    document.getText("content").insert(0, frontmatter + body + (long ? "\n\nAnother paragraph.".repeat(30) : ""));
    return document;
  });
  const [connected, setConnected] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [selection] = useState(() => {
    const text = document.getText("content");
    return {
      anchor: Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, frontmatter.length + 8)),
      focus: Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, frontmatter.length + 24)),
    };
  });
  useEffect(() => () => document.destroy(), [document]);
  const participants: MarkdownCollaboration["participants"] = connected
    ? [{ ...participant, selection: collapsed ? { anchor: selection.focus, focus: selection.focus } : selection }]
    : [];
  return (
    <Stack gap="md" maxW={narrow ? "2xs" : "full"}>
      <Button alignSelf="start" onClick={() => setConnected(!connected)}>
        {connected ? "Disconnect" : "Reconnect"}
      </Button>
      <Button
        alignSelf="start"
        onClick={() => document.getText("content").insert(frontmatter.length, "Peer prefix.\n\n")}
      >
        Insert before selection
      </Button>
      <Button alignSelf="start" onClick={() => setCollapsed(!collapsed)}>
        Toggle selection
      </Button>
      <Box h="24rem" minH="0" borderWidth="1px" borderColor="border.subtle" data-testid="document-frame">
        <Stack gap="0" h="full" minH="0">
          <DocumentParticipants participants={participants} label="Other editors" />
          <Box flex="1" minH="0">
            <MarkdownEditor defaultState="" isEditable collaboration={{ document, participants }} />
          </Box>
        </Stack>
      </Box>
    </Stack>
  );
};

const meta = {
  component: MarkdownEditor,
} satisfies CanvasMeta<typeof MarkdownEditor>;
type Story = CanvasFrame<typeof meta>;

export const RemoteSelection: Story = {
  id: "patterns-editors-markdown-editor-presence--remote-selection",
  render: () => <PresenceScene />,
};
export const Narrow: Story = {
  id: "patterns-editors-markdown-editor-presence--narrow",
  render: () => <PresenceScene narrow />,
};
export const Scrolling: Story = {
  id: "patterns-editors-markdown-editor-presence--scrolling",
  render: () => <PresenceScene long />,
};

export const MarkdownEditorPresenceExamples = createExamples(meta, { RemoteSelection, Narrow, Scrolling });
