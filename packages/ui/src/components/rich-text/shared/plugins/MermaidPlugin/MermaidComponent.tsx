import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLexicalEditable } from "@lexical/react/useLexicalEditable";
import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { $getNodeByKey } from "lexical";
import { useEffect, useState } from "react";
import { MermaidRenderer } from "@/components/mermaid-renderer";
import { $isMermaidNode } from "./MermaidNode";

interface MermaidComponentProps {
  code: string;
  nodeKey: string;
}

export default function MermaidComponent(props: MermaidComponentProps) {
  const { code, nodeKey } = props;
  const [editor] = useLexicalComposerContext();
  const isEditable = useLexicalEditable();
  const [isEditing, setIsEditing] = useState(false);
  const [draftCode, setDraftCode] = useState(code);
  const [previewCode, setPreviewCode] = useState(code);

  useEffect(() => {
    setDraftCode(code);
    setPreviewCode(code);
  }, [code]);

  const commitCodeChanges = () => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isMermaidNode(node)) {
        node.setCode(draftCode);
      }
    });

    setPreviewCode(draftCode);
    setIsEditing(false);
  };

  const cancelEditing = () => {
    setDraftCode(previewCode);
    setIsEditing(false);
  };

  if (!isEditing) {
    return (
      <MermaidRenderer
        key={previewCode}
        code={previewCode}
        isEditable={isEditable}
        onRequestEdit={isEditable ? () => setIsEditing(true) : undefined}
      />
    );
  }

  return (
    <div className="pstdio-markdown-mermaid-edit">
      <div
        className="pstdio-flex"
        style={{
          justifyContent: "flex-end",
          alignItems: "center",
          gap: "var(--pstdio-space-md)",
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
          backgroundColor: "var(--ui-muted)",
        }}
      >
        <Button data-size="xs" data-variant="subtle" onClick={cancelEditing}>
          Cancel
        </Button>
        <Button data-size="xs" data-variant="primary" onClick={commitCodeChanges}>
          Preview
        </Button>
      </div>
      <div style={{ padding: "var(--pstdio-space-lg)", backgroundColor: "var(--ui-muted)" }}>
        <Textarea
          value={draftCode}
          onChange={(event) => setDraftCode(event.target.value)}
          className="pstdio-markdown-mermaid-source"
          spellCheck={false}
        />
      </div>
    </div>
  );
}
