import { ContentEditable as LexicalContentEditable } from "@lexical/react/LexicalContentEditable";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";

import { documentPadding } from "../../markdown-editor-presentation";
import "../../theme/markdown-editor-presentation.css";

interface ContentEditableProps {
  ariaLabel?: string;
  tabIndex?: number;
  onRef?: (elem: HTMLDivElement) => void;
  fullWidth?: boolean;
  padding?: string;
  documentInset?: boolean;
  isRichMessage?: boolean;
  scrollable?: boolean;
}

export function ContentEditable({
  ariaLabel,
  tabIndex,
  onRef,
  fullWidth = false,
  padding,
  documentInset = false,
  isRichMessage = false,
  scrollable = true,
}: ContentEditableProps) {
  const editor = (
    <div ref={onRef} style={{ width: "100%", minHeight: "100%", padding: documentPadding(padding, documentInset) }}>
      <LexicalContentEditable
        aria-label={ariaLabel}
        tabIndex={tabIndex}
        data-testid="content-editable"
        className="pstdio-markdown-editable pstdio-markdown-document-width"
        data-full-width={fullWidth || undefined}
      />
    </div>
  );

  if (!scrollable) return editor;

  return (
    <ScrollArea className="pstdio-markdown-scroll rich-text" data-rich-message={isRichMessage ? "true" : undefined}>
      <ScrollAreaViewport>
        <ScrollAreaContent>{editor}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
}
