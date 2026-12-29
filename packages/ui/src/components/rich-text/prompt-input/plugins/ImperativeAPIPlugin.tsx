import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createParagraphNode, $createTextNode, $getRoot, HISTORY_MERGE_TAG, HISTORY_PUSH_TAG } from "lexical";
import { useContext, useImperativeHandle, useLayoutEffect } from "react";
import { $restoreReferences, registerPromptReferenceBoundaries } from "../../shared/reference-badges";
import { ReferenceSearchContext } from "../../shared/reference-context";
import { generateEditorStateFromString } from "../utils";

export const RESTORE_REFERENCES_TAG = "restore-references";

export interface PromptEditorRef {
  /** Replace text and report it through onChange with its matching editor state. */
  setEditorValue: (value: string) => void;
  /** Add text as a Markdown quote below the current text and focus the empty line after it. */
  appendQuote: (text: string) => void;
}

const $appendQuote = (text: string) => {
  const root = $getRoot();
  const isBlank = () => root.getLastChild()?.getTextContentSize() === 0;
  while (isBlank()) root.getLastChild()?.remove();
  const quote = text.split("\n").map((line) => `> ${line}`.trimEnd());
  // Blank lines keep the quote apart from the text before it and the reply after it.
  const lines = [...(root.isEmpty() ? [] : [""]), ...quote, "", ""];
  for (const line of lines) {
    const paragraph = $createParagraphNode();
    if (line) paragraph.append($createTextNode(line));
    root.append(paragraph);
  }
  root.selectEnd();
};

export function ImperativeAPIPlugin({ editorRef }: { editorRef: React.ForwardedRef<PromptEditorRef> }) {
  const [editor] = useLexicalComposerContext();

  useLayoutEffect(() => registerPromptReferenceBoundaries(editor), [editor]);
  const picks = useContext(ReferenceSearchContext)?.picks;
  useLayoutEffect(() => {
    if (picks)
      editor.update(() => $restoreReferences(picks), {
        tag: [HISTORY_MERGE_TAG, RESTORE_REFERENCES_TAG],
        discrete: true,
      });
  }, [editor, picks]);

  useImperativeHandle(
    editorRef,
    () => ({
      setEditorValue: (value: string) => {
        // Keep text and selection in one state when replacement runs inside a key command.
        const state = editor.parseEditorState(JSON.stringify(generateEditorStateFromString(value)), () => {
          if (picks) $restoreReferences(picks);
          $getRoot().selectEnd();
        });
        editor.setEditorState(state);
        editor.focus();
      },
      appendQuote: (text: string) => {
        // An editor that was locked restores its old caret on focus. Let that happen before the quote moves the caret.
        editor.getRootElement()?.focus({ preventScroll: true });
        // The draft keeps its badges, and one undo takes the quote out again.
        editor.update(() => $appendQuote(text), { tag: HISTORY_PUSH_TAG, discrete: true });
        editor.focus();
      },
    }),
    [editor, picks],
  );

  return null;
}
