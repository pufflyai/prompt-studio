import { $isListItemNode, registerCheckList } from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import { $getNearestNodeFromDOMNode, COMMAND_PRIORITY_HIGH, KEY_DOWN_COMMAND } from "lexical";
import { useEffect } from "react";

export const MarkdownChecklistPlugin = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      mergeRegister(
        registerCheckList(editor),
        editor.registerCommand(
          KEY_DOWN_COMMAND,
          (event) => {
            if (!editor.isEditable() || (event.key !== " " && event.key !== "Enter")) return false;
            const item = event.target;
            if (!(item instanceof HTMLElement) || !item.matches('li[role="checkbox"]')) return false;
            const node = $getNearestNodeFromDOMNode(item);
            if (!$isListItemNode(node) || node.getChecked() === undefined) return false;
            event.preventDefault();
            if (event.key === "Enter") node.toggleChecked();
            return true;
          },
          COMMAND_PRIORITY_HIGH,
        ),
      ),
    [editor],
  );
  return null;
};
