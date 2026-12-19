import { $isListItemNode, type ListItemNode, registerCheckList } from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $findMatchingParent, mergeRegister } from "@lexical/utils";
import {
  $getNearestNodeFromDOMNode,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  KEY_ARROW_LEFT_COMMAND,
  KEY_DOWN_COMMAND,
} from "lexical";
import { useEffect } from "react";

const $selectedChecklistItem = (): ListItemNode | null => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const item = $findMatchingParent(selection.anchor.getNode(), $isListItemNode);
  return $isListItemNode(item) && item.getChecked() !== undefined ? item : null;
};

/**
 * Lexical lets a task take keyboard focus, where Enter, Space and End stop editing text. Tasks here keep focus in
 * the text: clicking the box toggles it, ← moves like it does in any other line, and ⌘↵ / Ctrl+Enter toggles a task.
 */
export const MarkdownChecklistPlugin = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    // Clicking a task's box or the empty end of its line focuses the task without moving the caret.
    // Return focus to the text, with the caret in that task.
    const keepFocusInText = (event: FocusEvent) => {
      const task = event.target;
      if (!(task instanceof HTMLElement) || !task.matches('li[role="checkbox"]')) return;
      editor.getRootElement()?.focus({ preventScroll: true });
      editor.update(() => {
        const item = $getNearestNodeFromDOMNode(task);
        if ($isListItemNode(item) && $selectedChecklistItem() !== item) item.selectEnd();
      });
    };
    return mergeRegister(
      registerCheckList(editor),
      editor.registerRootListener((root, previous) => {
        previous?.removeEventListener("focusin", keepFocusInText);
        root?.addEventListener("focusin", keepFocusInText);
      }),
      editor.registerCommand(
        KEY_ARROW_LEFT_COMMAND,
        () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
          const item = $selectedChecklistItem();
          const { anchor } = selection;
          // Handled without preventDefault: the browser moves the caret and Lexical does not focus the box.
          return (
            item !== null &&
            (anchor.type === "element" || (anchor.offset === 0 && item.getFirstDescendant() === anchor.getNode()))
          );
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => {
          if (!editor.isEditable() || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return false;
          if (event.shiftKey || event.altKey) return false;
          const item = $selectedChecklistItem();
          if (!item) return false;
          event.preventDefault();
          item.toggleChecked();
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor]);
  return null;
};
