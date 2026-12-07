import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLexicalEditable } from "@lexical/react/useLexicalEditable";
import { useLayoutEffect } from "react";

/** Focus the editor once a request is pending and the editor is editable, then report completion. */
export const FocusRequestPlugin = (props: { requested: boolean; isEditable: boolean; onComplete?: () => void }) => {
  const { requested, isEditable, onComplete } = props;
  const [editor] = useLexicalComposerContext();
  // `isEditable` is the intended state. Lexical renders the DOM attribute in the same commit as
  // `rendered`, so both are true only when the browser can focus the editor and it stays unlocked.
  const rendered = useLexicalEditable();

  useLayoutEffect(() => {
    if (!requested || !isEditable || !rendered) return;
    const root = editor.getRootElement();
    const document = root?.ownerDocument ?? globalThis.document;
    const completeFocusRequest = () => {
      const active = document.activeElement;
      // A selected menu can still own focus while its closed state restores the trigger.
      if (active instanceof HTMLElement && active.closest('[role="menu"]:is([data-closed], [data-state="closed"])'))
        return;
      document.removeEventListener("focusin", completeFocusRequest);
      observer.disconnect();
      // Keep focus in a field, embedded view, open menu or navigation row the person chose.
      const focusElsewhere =
        active instanceof HTMLElement &&
        !root?.contains(active) &&
        (active.isContentEditable ||
          active.matches("input, textarea, select, iframe") ||
          active.closest('[role="menu"], [role="option"], [role="treeitem"], [role="tab"]'));
      if (!focusElsewhere) root?.focus();
      onComplete?.();
    };
    // Context menus may release focus by unmounting instead of focusing a trigger.
    const observer = new MutationObserver(completeFocusRequest);
    document.addEventListener("focusin", completeFocusRequest);
    observer.observe(document, { childList: true, subtree: true, attributeFilter: ["data-closed", "data-state"] });
    completeFocusRequest();
    return () => {
      document.removeEventListener("focusin", completeFocusRequest);
      observer.disconnect();
    };
  }, [requested, isEditable, rendered, editor, onComplete]);

  return null;
};
