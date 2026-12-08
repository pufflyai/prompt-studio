/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { CollaborativeMarkdown, type MarkdownSelection } from "@pstdio/ui-core/collaborative-markdown";
import { Button } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import { Gallery } from "../gallery-frame";

const Example = ({ theme, readOnly }: { theme: CanvasTheme; readOnly: boolean }) => {
  const [document, setDocument] = useState<Y.Doc>();
  const [alex, setAlex] = useState<MarkdownSelection | null>(null);
  const [sam, setSam] = useState<MarkdownSelection | null>(null);
  useEffect(() => {
    const shared = new Y.Doc();
    shared
      .getText("content")
      .insert(0, "# Launch notes\n\nReview the **release checklist**.\n\n## Follow-up\n\n- Confirm the install\n");
    setDocument(shared);
    return () => shared.destroy();
  }, []);
  return (
    <Gallery canvasTheme={theme} title="Collaborative Markdown">
      {document && (
        <Button
          onClick={() => {
            const shared = document.getText("content");
            shared.insert(0, "Draft\n\n");
            shared.insert(0, "# Review\n\n");
          }}
        >
          Insert peer notes
        </Button>
      )}
      {document && (
        <div
          css={{
            display: "grid",
            gap: "var(--pstdio-space-md)",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 20rem), 1fr))",
          }}
        >
          <CollaborativeMarkdown
            label="Alex's editor"
            document={document}
            readOnly={readOnly}
            participants={[{ id: "sam", label: "Sam", selection: sam }]}
            onSelectionChange={setAlex}
          />
          <CollaborativeMarkdown
            label="Sam's editor"
            document={document}
            participants={[{ id: "alex", label: "Alex", selection: alex }]}
            onSelectionChange={setSam}
          />
        </div>
      )}
    </Gallery>
  );
};
export default { title: "Recipes/Collaborative Markdown", fullscreen: true } satisfies CanvasMeta;
export const Document = {
  args: { readOnly: false },
  controls: { readOnly: { type: "boolean", label: "Alex is read only" } },
  render: ({ readOnly }, { theme }) => <Example theme={theme} readOnly={readOnly} />,
} satisfies CanvasFrame;
