import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $getRoot, HISTORY_MERGE_TAG } from "lexical";
import { useContext, useImperativeHandle, useLayoutEffect } from "react";
import { $restoreReferences, registerPromptReferenceBoundaries } from "../../shared/reference-badges";
import { ReferenceSearchContext } from "../../shared/reference-context";
import { generateEditorStateFromString } from "../utils";

export const RESTORE_REFERENCES_TAG = "restore-references";

export interface PromptEditorRef {
  /** Replace text and report it through onChange with its matching editor state. */
  setEditorValue: (value: string) => void;
}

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
    }),
    [editor, picks],
  );

  return null;
}
