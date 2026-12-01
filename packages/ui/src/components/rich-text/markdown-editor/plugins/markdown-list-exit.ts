import {
  $handleListInsertParagraph,
  $isListItemNode,
  $isListNode,
  type ListItemNode,
  type ListNode,
} from "@lexical/list";
import { $findMatchingParent } from "@lexical/utils";
import { $createParagraphNode, $getSelection, $isElementNode, $isParagraphNode, $isRangeSelection } from "lexical";

/**
 * Nested lists stay with the item above them. A split can carry an item's nested
 * list into the new item, and leaving a level wraps the remaining siblings in a
 * new item; both rejoin the preceding item instead of moving below the paragraph.
 */
const $keepNestedListsAbove = (item: ListItemNode) => {
  const owner = item.getPreviousSibling();
  if (!$isListItemNode(owner)) return;
  const adopt = (list: ListNode) => {
    const last = owner.getLastChild();
    if ($isListNode(last) && last.getListType() === list.getListType()) {
      last.append(...list.getChildren());
      list.remove();
    } else owner.append(list);
  };
  for (const child of item.getChildren()) if ($isListNode(child)) adopt(child);
  let wrapper = item.getNextSibling();
  while ($isListItemNode(wrapper) && wrapper.getChildrenSize() > 0 && wrapper.getChildren().every($isListNode)) {
    for (const list of wrapper.getChildren<ListNode>()) adopt(list);
    wrapper.remove();
    wrapper = item.getNextSibling();
  }
};

/**
 * Splits the list item at the caret and moves the rest of the line into a plain
 * paragraph after the outermost list, so a list can be left from any item.
 */
export const $exitListAtSelection = (): boolean => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  // Removing a selection leaves the caret at its start; a start outside a list keeps the default line break.
  const start = selection.isBackward() ? selection.focus : selection.anchor;
  if (!$findMatchingParent(start.getNode(), $isListItemNode)) return false;
  const next = selection.insertParagraph();
  if (!$isListItemNode(next)) return false;
  $keepNestedListsAbove(next);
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
    if ($isListItemNode(block)) $keepNestedListsAbove(block);
  }
  // A list Lexical cannot lift further keeps the text in the item it reached.
  const current = $getSelection();
  const block = $isRangeSelection(current) ? current.anchor.getNode() : null;
  if ($isElementNode(block)) block.append(...rest.getChildren()).selectStart();
  return true;
};
