import { useContext, useEffect, useRef } from "react";
import type { PromptEditorRef } from "../../rich-text";
import { ReferenceSearchContext } from "../../rich-text/shared/reference-context";
import { movePromptHistory } from "./chat-input-history";

interface ChatInputHistoryOptions {
  recentUserMessages: string[];
  readText: () => string;
  blocked: boolean;
  resetKey: string;
  onChange?: (text: string) => void;
}

export const useChatInputHistory = (options: ChatInputHistoryOptions) => {
  const { recentUserMessages, readText, blocked, resetKey, onChange } = options;
  const editorRef = useRef<PromptEditorRef>(null);
  const historyIndex = useRef<number | null>(null);
  const references = useContext(ReferenceSearchContext);
  const recalledText = useRef<string | undefined>(undefined);
  const prompts = recentUserMessages;
  const signature = JSON.stringify(prompts);
  const resetSignature = JSON.stringify([signature, resetKey, blocked]);
  const previousResetSignature = useRef(resetSignature);
  useEffect(() => {
    if (previousResetSignature.current === resetSignature) return;
    previousResetSignature.current = resetSignature;
    historyIndex.current = null;
  }, [resetSignature]);

  const reset = () => {
    historyIndex.current = null;
  };
  const change = (value: string) => {
    if (historyIndex.current !== null && value !== recalledText.current) reset();
    onChange?.(value);
  };
  const recall = (direction: "previous" | "next") => {
    if (blocked) return false;
    const movement = movePromptHistory(historyIndex.current, direction, readText(), prompts.length);
    if (!movement) return false;
    historyIndex.current = movement.index;
    const value = movement.index === null ? "" : prompts[movement.index];
    recalledText.current = references?.recall?.(value) ?? value;
    editorRef.current?.setEditorValue(recalledText.current);
    return true;
  };
  return { editorRef, reset, change, recallPrevious: () => recall("previous"), recallNext: () => recall("next") };
};
