import { $handleListInsertParagraph, $isListItemNode } from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $findMatchingParent } from "@lexical/utils";
import {
  $createParagraphNode,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  INSERT_LINE_BREAK_COMMAND,
} from "lexical";
import { useEffect } from "react";

/**
 * Splits the list item at the caret and moves the rest of the line into a plain
 * paragraph after the outermost list, so a list can be left from any item.
 */
export const $exitListAtSelection = (): boolean => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !$findMatchingParent(selection.anchor.getNode(), $isListItemNode)) return false;
  const next = selection.insertParagraph();
  if (!$isListItemNode(next)) return false;
  // Hold the rest of the line aside so the new item is empty, which lets Lexical
  // lift it out one list level at a time.
  const rest = $createParagraphNode().append(...next.getChildren());
  next.select();
  while ($handleListInsertParagraph()) {
    const current = $getSelection();
    if (!$isRangeSelection(current)) break;
    const block = current.anchor.getNode();
    if ($isParagraphNode(block)) {
      block.append(...rest.getChildren()).selectStart();
      return true;
    }
  }
  // A list Lexical cannot lift further keeps the text in the item it reached.
  const current = $getSelection();
  const block = $isRangeSelection(current) ? current.anchor.getNode() : null;
  if ($isElementNode(block)) block.append(...rest.getChildren()).selectStart();
  return true;
};

/** Shift+Enter in a list item leaves the list instead of adding a line break inside the item. */
export const MarkdownListExitPlugin = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () => editor.registerCommand(INSERT_LINE_BREAK_COMMAND, $exitListAtSelection, COMMAND_PRIORITY_LOW),
    [editor],
  );
  return null;
};
