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
  shouldAcceptSuggestion,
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
  /** Fill in the suggested text. Return false to type a space. */
  onAcceptSuggestion?: () => boolean;
}

const insertModifiedEnter = (editor: LexicalEditor, event: KeyboardEvent) => {
  event.preventDefault();
  if (event.shiftKey) editor.dispatchCommand(INSERT_LINE_BREAK_COMMAND, false);
  else editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
};

const handleTypeaheadKey = (editor: LexicalEditor, event: KeyboardEvent) => {
  if (event.key !== "Enter" || shouldSubmitOnEnter(event)) return false;
  insertModifiedEnter(editor, event);
  return true;
};

const submitOnce = (event: KeyboardEvent, send?: () => void) => {
  event.preventDefault();
  if (!event.repeat) send?.();
  return true;
};

export function KeyboardShortcutPlugin(props: KeyboardShortcutPluginProps) {
  const { onSubmit, onSubmitNow, onRecallPrevious, onRecallNext, onAcceptSuggestion } = props;
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if (event.isComposing) return false;
        if (editor.getRootElement()?.hasAttribute("aria-controls")) return handleTypeaheadKey(editor, event);
        if (shouldSubmitOnEnter(event)) return submitOnce(event, onSubmit);
        if (onSubmitNow && shouldSubmitDirectly(event)) return submitOnce(event, onSubmitNow);

        if (
          (shouldRecallPrevious(event) && onRecallPrevious?.()) ||
          (shouldRecallNext(event) && onRecallNext?.()) ||
          (shouldAcceptSuggestion(event) && onAcceptSuggestion?.())
        ) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );
  }, [editor, onSubmit, onSubmitNow, onRecallPrevious, onRecallNext, onAcceptSuggestion]);

  return null;
}
