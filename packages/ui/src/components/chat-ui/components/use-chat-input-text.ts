import { useState } from "react";
import { getTextFromSerializedEditorState } from "../../rich-text";

const createDraft = (initialState: string, initialText = getTextFromSerializedEditorState(initialState)) => {
  let state = initialState;
  let text = initialText;
  const listeners = new Set<() => void>();
  return {
    read: () => text,
    serialized: () => state,
    change(value: string, serialized: string) {
      text = value;
      state = serialized;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

// Lexical owns edits. Only the action row subscribes to the draft, and only its action can change.
// A replacement from the host or a submission starts a new editor with its own history.
export const useChatInputText = (defaultState: string, replaceDraft = false) => {
  const [seed, setSeed] = useState(() => ({
    adopted: defaultState,
    editorState: defaultState,
    editorKey: 0,
    draft: createDraft(defaultState),
  }));
  const remountEditor = (state: string, text?: string, adopted?: string) => {
    setSeed((current) => ({
      // A pending submission can finish after the host has adopted the cleared draft.
      adopted: adopted ?? current.adopted,
      editorState: state,
      editorKey: current.editorKey + 1,
      draft: createDraft(state, text),
    }));
  };
  if (seed.adopted !== defaultState || replaceDraft) {
    const current = seed.draft.serialized();
    if (
      defaultState !== current &&
      getTextFromSerializedEditorState(defaultState) !== getTextFromSerializedEditorState(current)
    ) {
      remountEditor(defaultState, undefined, defaultState);
    } else if (seed.adopted !== defaultState) {
      setSeed({ ...seed, adopted: defaultState });
    }
  }
  return { ...seed, remountEditor };
};
