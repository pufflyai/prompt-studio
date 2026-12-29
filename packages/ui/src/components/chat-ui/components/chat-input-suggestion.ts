import type { RefObject } from "react";
import type { PromptEditorRef } from "../../rich-text";

interface SuggestedReplyInput {
  text: string | undefined;
  /** The agent is working or the input is locked, so nothing is offered. */
  blocked: boolean;
  /** Announced when there is no suggestion. */
  ariaDescription: string | undefined;
  readDraft: () => string;
  editorRef: RefObject<PromptEditorRef | null>;
}

export const suggestedReplyInput = (input: SuggestedReplyInput) => {
  const { text, blocked, ariaDescription, readDraft, editorRef } = input;
  if (!text || blocked) return { text: undefined, ariaDescription, accept: undefined };
  return {
    text,
    ariaDescription: `Suggested reply: ${text} Press Space in the empty input to use it.`,
    accept: () => {
      // The draft is read at the key press; anything typed keeps Space an ordinary space.
      if (readDraft() || !editorRef.current) return false;
      editorRef.current.setEditorValue(text);
      return true;
    },
  };
};
