import { $handleListInsertParagraph } from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_NORMAL,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_ENTER_COMMAND,
  type LexicalEditor,
} from "lexical";
import { useEffect } from "react";
import { $exitListAtSelection } from "./markdown-list-exit";

/**
 * Enter submits. Shift+Enter does what Enter does in a document: it starts a new
 * paragraph or list item, or leaves an empty list item. Typeahead menus handle
 * Enter before Lexical turns it into a paragraph, so choosing an option never submits.
 */
export const registerMarkdownSubmit = (editor: LexicalEditor, onSubmit: () => void) =>
  mergeRegister(
    editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        if (!event || event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)
          return false;
        const root = editor.getRootElement();
        const id = root?.getAttribute("aria-controls");
        if (!id || !root?.ownerDocument.getElementById(id)?.querySelector("[data-reference-complete]")) return false;
        event.preventDefault();
        onSubmit();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      INSERT_PARAGRAPH_COMMAND,
      () => {
        onSubmit();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    ),
    editor.registerCommand(
      INSERT_LINE_BREAK_COMMAND,
      () => {
        if ($handleListInsertParagraph()) return true;
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        selection.insertParagraph();
        return true;
      },
      COMMAND_PRIORITY_NORMAL,
    ),
  );

/**
 * With `onSubmit`, Enter submits the exported Markdown. Without it, Enter keeps
 * Lexical's behavior and Shift+Enter in a list item leaves the list.
 */
export const MarkdownEnterPlugin = (props: { onSubmit?: (markdown: string) => void; exportMarkdown(): string }) => {
  const { onSubmit, exportMarkdown } = props;
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      onSubmit
        ? registerMarkdownSubmit(editor, () => onSubmit(exportMarkdown()))
        : editor.registerCommand(INSERT_LINE_BREAK_COMMAND, $exitListAtSelection, COMMAND_PRIORITY_LOW),
    [editor, onSubmit, exportMarkdown],
  );
  return null;
};
