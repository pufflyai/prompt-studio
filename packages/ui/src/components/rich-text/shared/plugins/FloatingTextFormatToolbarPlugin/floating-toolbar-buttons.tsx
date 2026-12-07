import type { HeadingTagType } from "@lexical/rich-text";
import { Button } from "@ui-sdk/react/button";
import { FORMAT_TEXT_COMMAND, type LexicalEditor } from "lexical";
import { Code, Link as LinkIcon, List, ListOrdered, ListTodo, TextQuote } from "lucide-react";
import { Tooltip } from "@/components/primitives/tooltip";
import type { BlockType } from "./resolve-block-type";

interface FloatingToolbarButtonsProps {
  editor: LexicalEditor;
  blockType: BlockType;
  isBold: boolean;
  isItalic: boolean;
  isUnderline: boolean;
  isCode: boolean;
  isLink: boolean;
  formatHeading: (headingSize: HeadingTagType) => void;
  formatList: (type: "bullet" | "number" | "check") => void;
  formatQuote: () => void;
  insertLink: () => void;
}

function ToolbarSeparator() {
  return <span className="pstdio-markdown-tool-divider" aria-hidden />;
}

export function FloatingToolbarButtons(props: FloatingToolbarButtonsProps) {
  const {
    editor,
    blockType,
    isBold,
    isItalic,
    isUnderline,
    isCode,
    isLink,
    formatHeading,
    formatList,
    formatQuote,
    insertLink,
  } = props;

  return (
    <div className="pstdio-markdown-tools">
      <Tooltip content="Bold">
        <Button
          aria-pressed={isBold}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}
          data-variant="ghost"
          aria-label="Bold"
          data-size="xs"
        >
          <span className="pstdio-markdown-tool-bold">B</span>
        </Button>
      </Tooltip>
      <Tooltip content="Italic">
        <Button
          aria-pressed={isItalic}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}
          data-variant="ghost"
          aria-label="Italic"
          data-size="xs"
        >
          <span className="pstdio-markdown-tool-italic">I</span>
        </Button>
      </Tooltip>
      <Tooltip content="Underline">
        <Button
          aria-pressed={isUnderline}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "underline")}
          data-variant="ghost"
          aria-label="Underline"
          data-size="xs"
        >
          <span className="pstdio-markdown-tool-underline">U</span>
        </Button>
      </Tooltip>
      <ToolbarSeparator />

      <Tooltip content="Heading 1">
        <Button
          aria-pressed={blockType === "h1"}
          data-variant="ghost"
          aria-label="Heading 1"
          data-size="xs"
          onClick={() => formatHeading("h1")}
        >
          <span className="pstdio-markdown-tool-heading">H1</span>
        </Button>
      </Tooltip>
      <Tooltip content="Heading 2">
        <Button
          aria-pressed={blockType === "h2"}
          data-variant="ghost"
          aria-label="Heading 2"
          data-size="xs"
          onClick={() => formatHeading("h2")}
        >
          <span className="pstdio-markdown-tool-heading">H2</span>
        </Button>
      </Tooltip>
      <Tooltip content="Heading 3">
        <Button
          aria-pressed={blockType === "h3"}
          data-variant="ghost"
          aria-label="Heading 3"
          data-size="xs"
          onClick={() => formatHeading("h3")}
        >
          <span className="pstdio-markdown-tool-heading">H3</span>
        </Button>
      </Tooltip>
      <ToolbarSeparator />

      <Tooltip content="Inline Code">
        <Button
          aria-pressed={isCode}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "code")}
          data-variant="ghost"
          aria-label="Inline Code"
          data-size="xs"
        >
          <Code size={14} />
        </Button>
      </Tooltip>
      <Tooltip content={isLink ? "Remove Link" : "Insert Link"}>
        <Button
          data-active={isLink || undefined}
          data-variant="ghost"
          aria-label={isLink ? "Remove Link" : "Insert Link"}
          data-size="xs"
          onClick={insertLink}
        >
          <LinkIcon size={14} />
        </Button>
      </Tooltip>
      <Tooltip content="Quote">
        <Button
          aria-pressed={blockType === "quote"}
          data-variant="ghost"
          aria-label="Quote"
          data-size="xs"
          onClick={formatQuote}
        >
          <TextQuote size={14} />
        </Button>
      </Tooltip>

      <ToolbarSeparator />

      <Tooltip content="Bulleted List">
        <Button
          aria-pressed={blockType === "bullet"}
          data-variant="ghost"
          aria-label="Bulleted List"
          data-size="xs"
          onClick={() => formatList("bullet")}
        >
          <List size={14} />
        </Button>
      </Tooltip>
      <Tooltip content="Numbered List">
        <Button
          aria-pressed={blockType === "number"}
          data-variant="ghost"
          aria-label="Numbered List"
          data-size="xs"
          onClick={() => formatList("number")}
        >
          <ListOrdered size={14} />
        </Button>
      </Tooltip>
      <Tooltip content="Check List">
        <Button
          aria-pressed={blockType === "check"}
          data-variant="ghost"
          aria-label="Check List"
          data-size="xs"
          onClick={() => formatList("check")}
        >
          <ListTodo size={14} />
        </Button>
      </Tooltip>
    </div>
  );
}
