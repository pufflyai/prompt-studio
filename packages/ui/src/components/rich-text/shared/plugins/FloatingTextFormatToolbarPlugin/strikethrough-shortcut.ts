import {
  COMMAND_PRIORITY_NORMAL,
  FORMAT_TEXT_COMMAND,
  IS_APPLE,
  isExactShortcutMatch,
  KEY_DOWN_COMMAND,
  type LexicalEditor,
} from "lexical";

/** Lexical binds bold, italic and underline only; ⌘⇧X / Ctrl+Shift+X matches common editors. */
export const registerStrikethroughShortcut = (editor: LexicalEditor) =>
  editor.registerCommand(
    KEY_DOWN_COMMAND,
    (event) => {
      if (!editor.isEditable()) return false;
      if (!isExactShortcutMatch(event, "x", { shiftKey: true, metaKey: IS_APPLE, ctrlKey: !IS_APPLE })) return false;
      event.preventDefault();
      return editor.dispatchCommand(FORMAT_TEXT_COMMAND, "strikethrough");
    },
    COMMAND_PRIORITY_NORMAL,
  );
