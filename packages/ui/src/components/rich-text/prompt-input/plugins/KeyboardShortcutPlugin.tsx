import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  COMMAND_PRIORITY_HIGH,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_DOWN_COMMAND,
  type LexicalEditor,
} from "lexical";
import { useEffect } from "react";
import {
  shouldRecallNext,
  shouldRecallPrevious,
  shouldSubmitDirectly,
  shouldSubmitOnEnter,
} from "./keyboard-shortcuts";

export interface KeyboardShortcutPluginProps {
  onSubmit?: () => void;
  onSubmitNow?: () => void;
  onRecallPrevious?: () => boolean;
  onRecallNext?: () => boolean;
}

const insertModifiedEnter = (editor: LexicalEditor, event: KeyboardEvent) => {
  event.preventDefault();
  if (event.shiftKey) editor.dispatchCommand(INSERT_LINE_BREAK_COMMAND, false);
  else editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
};

const typeaheadOwnsKey = (editor: LexicalEditor, event: KeyboardEvent) => {
  const root = editor.getRootElement();
  const menuId = root?.getAttribute("aria-controls");
  if (!menuId) return false;
  // A complete shorthand can be sent while suggestions for longer matches remain open.
  return (
    event.key !== "Enter" || !root?.ownerDocument.getElementById(menuId)?.querySelector("[data-reference-complete]")
  );
};

const handleTypeaheadKey = (editor: LexicalEditor, event: KeyboardEvent) => {
  if (event.key !== "Enter" || shouldSubmitOnEnter(event)) return false;
  insertModifiedEnter(editor, event);
  return true;
};

const handleDirectSend = (event: KeyboardEvent, send?: () => void) => {
  if (!send || !shouldSubmitDirectly(event)) return false;
  event.preventDefault();
  if (!event.repeat) send();
  return true;
};

export function KeyboardShortcutPlugin(props: KeyboardShortcutPluginProps) {
  const { onSubmit, onSubmitNow, onRecallPrevious, onRecallNext } = props;
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if (event.isComposing) return false;
        if (typeaheadOwnsKey(editor, event)) return handleTypeaheadKey(editor, event);
        if (handleDirectSend(event, onSubmitNow)) return true;
        if (shouldSubmitOnEnter(event)) {
          event.preventDefault();
          onSubmit?.();
          return true;
        }

        if ((shouldRecallPrevious(event) && onRecallPrevious?.()) || (shouldRecallNext(event) && onRecallNext?.())) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );
  }, [editor, onSubmit, onSubmitNow, onRecallPrevious, onRecallNext]);

  return null;
}
