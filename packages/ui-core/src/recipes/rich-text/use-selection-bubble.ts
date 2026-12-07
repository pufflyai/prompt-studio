import { $getSelection, $isRangeSelection, type LexicalEditor, type RangeSelection } from "lexical";
import { useEffect, useRef, useState } from "react";

export const useSelectionBubble = (editor: LexicalEditor, editingLink: boolean) => {
  const toolbar = useRef<HTMLDivElement>(null);
  const savedSelection = useRef<RangeSelection | null>(null);
  const [range, setRange] = useState<Range | null>(null);

  const [root, setRoot] = useState<HTMLElement | null>(null);
  useEffect(() => editor.registerRootListener(setRoot), [editor]);

  useEffect(() => {
    // Each editor observes selections in its own document, including Canvas iframes.
    if (!root) return;
    const doc = root.ownerDocument;
    const sync = () => {
      if (editingLink || toolbar.current?.contains(doc.activeElement)) return;
      const selection = doc.getSelection();
      if (
        !selection ||
        selection.isCollapsed ||
        !selection.rangeCount ||
        !root.contains(selection.anchorNode) ||
        !root.contains(selection.focusNode) ||
        !root.contains(doc.activeElement)
      ) {
        setRange(null);
        return;
      }
      const selected = editor.getEditorState().read(() => $getSelection());
      if (!$isRangeSelection(selected) || selected.isCollapsed()) {
        setRange(null);
        return;
      }
      savedSelection.current = selected.clone();
      setRange(selection.getRangeAt(0).cloneRange());
    };
    const focusToolbar = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "F10" && toolbar.current) {
        event.preventDefault();
        toolbar.current.querySelector<HTMLButtonElement>("button")?.focus();
      } else if (event.key === "Escape") setRange(null);
    };
    doc.addEventListener("selectionchange", sync);
    doc.addEventListener("focusin", sync);
    root.addEventListener("keydown", focusToolbar);
    const stop = editor.registerUpdateListener(sync);
    sync();
    return () => {
      stop();
      doc.removeEventListener("selectionchange", sync);
      doc.removeEventListener("focusin", sync);
      root.removeEventListener("keydown", focusToolbar);
    };
  }, [root, editor, editingLink]);

  return { range, toolbar, savedSelection, dismiss: () => setRange(null) };
};
