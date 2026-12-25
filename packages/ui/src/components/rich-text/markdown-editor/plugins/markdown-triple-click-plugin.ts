import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $findMatchingParent,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
} from "lexical";
import { useEffect } from "react";

/**
 * Browsers end a triple click's selection at the start of the next block, so typing would merge the two.
 * The selection ends with the clicked block instead.
 */
export const $selectClickedBlock = (event: MouseEvent) => {
  const selection = $getSelection();
  if (event.detail !== 3 || !$isRangeSelection(selection) || selection.focus.offset !== 0) return false;
  const block = $findMatchingParent(selection.anchor.getNode(), (node) => $isElementNode(node) && !node.isInline());
  const focus = selection.focus.getNode();
  if (!$isElementNode(block) || block.is(focus) || block.isParentOf(focus)) return false;
  block.select(0, block.getChildrenSize());
  return false;
};

export const MarkdownTripleClickPlugin = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => editor.registerCommand(CLICK_COMMAND, $selectClickedBlock, COMMAND_PRIORITY_CRITICAL), [editor]);
  return null;
};
