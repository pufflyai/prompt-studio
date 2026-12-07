import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";

import * as Y from "yjs";
import { DocumentParticipants } from "../../primitives/document-participants";
import { MarkdownEditor } from "./markdown-editor";
import type { MarkdownCollaboration } from "./plugins/markdown-collaboration-plugin";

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
      <div
        data-testid="document-frame"
        style={{
          height: "24rem",
          minHeight: 0,
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div className="pstdio-stack" style={{ gap: 0, height: "100%", minHeight: 0 }}>
          <DocumentParticipants participants={participants} label="Other editors" />
          <div style={{ flex: "1", minHeight: 0 }}>
            <MarkdownEditor defaultState="" isEditable collaboration={{ document, participants }} />
          </div>
        </div>
      </div>
    </Stack>
  );
};

const meta = {
  title: "UI V1/Design system/Patterns/Editors/Markdown editor/Presence",
  component: MarkdownEditor,
} satisfies CanvasMeta<typeof MarkdownEditor>;
export default meta;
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
