import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createHeadingNode, $createQuoteNode, $isHeadingNode, $isQuoteNode } from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { $createParagraphNode, $getSelection, $isRangeSelection, FORMAT_TEXT_COMMAND } from "lexical";
import { Code2, List, ListChecks, ListOrdered, TextQuote } from "lucide-react";
import type { ReactNode } from "react";
import { IconButtonTooltip } from "../../components/icon-button";

export const BubbleSeparator = () => <span className="pstdio-rich-separator" aria-hidden="true" />;

const Action = ({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <IconButtonTooltip delay={0} label={label}>
    <ToolbarButton aria-pressed={active} onClick={onClick}>
      {children}
    </ToolbarButton>
  </IconButtonTooltip>
);

export const FormattingActions = () => {
  const [editor] = useLexicalComposerContext();
  const state = editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    const node = selection.anchor.getNode();
    const ancestors = [node, ...node.getParents()];
    return {
      heading: ancestors.find($isHeadingNode)?.getTag(),
      list: ancestors.find($isListNode)?.getListType(),
      quote: ancestors.some($isQuoteNode),
      bold: selection.hasFormat("bold"),
      italic: selection.hasFormat("italic"),
      code: selection.hasFormat("code"),
    };
  });
  return (
    <>
      <span className="pstdio-rich-group">
        <Action label="Bold" active={!!state?.bold} onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}>
          <strong>B</strong>
        </Action>
        <Action
          label="Italic"
          active={!!state?.italic}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}
        >
          <em>I</em>
        </Action>
        <Action
          label="Inline code"
          active={!!state?.code}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "code")}
        >
          <Code2 />
        </Action>
      </span>
      <BubbleSeparator />
      <span className="pstdio-rich-group">
        {(["h1", "h2", "h3"] as const).map((tag) => (
          <Action
            key={tag}
            label={`Heading ${tag[1]}`}
            active={state?.heading === tag}
            onClick={() =>
              editor.update(() =>
                $setBlocksType($getSelection(), () =>
                  state?.heading === tag ? $createParagraphNode() : $createHeadingNode(tag),
                ),
              )
            }
          >
            {tag.toUpperCase()}
          </Action>
        ))}
        <Action
          label="Quote"
          active={!!state?.quote}
          onClick={() =>
            editor.update(() =>
              $setBlocksType($getSelection(), () => (state?.quote ? $createParagraphNode() : $createQuoteNode())),
            )
          }
        >
          <TextQuote />
        </Action>
      </span>
      <BubbleSeparator />
      <span className="pstdio-rich-group">
        {(
          [
            ["Bulleted list", "bullet", INSERT_UNORDERED_LIST_COMMAND, List],
            ["Numbered list", "number", INSERT_ORDERED_LIST_COMMAND, ListOrdered],
            ["Checklist", "check", INSERT_CHECK_LIST_COMMAND, ListChecks],
          ] as const
        ).map(([label, type, command, Icon]) => (
          <Action
            key={type}
            label={label}
            active={state?.list === type}
            onClick={() => editor.dispatchCommand(state?.list === type ? REMOVE_LIST_COMMAND : command, undefined)}
          >
            <Icon />
          </Action>
        ))}
      </span>
    </>
  );
};
