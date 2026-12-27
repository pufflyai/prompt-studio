import { useEffect, useRef } from "react";
import { useFieldDraft } from "./field-draft";
import { clampToRange } from "./numeric-value";

interface NumberFormInput {
  value: number;
  min?: number;
  max?: number;
  /** Milliseconds between the last keystroke and the save. */
  delay: number;
  onCommit: (value: number) => void;
  /** Follows complete values before they are saved. Undefined when the edit ended at the saved value. */
  onDraft?: (value: number | undefined) => void;
}

/** Only complete values inside the range are edits. Anything else stays in the field until the person leaves it. */
export const useNumberForm = (input: NumberFormInput) => {
  const { value, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY, delay, onCommit, onDraft } = input;
  const { draft, setDraft, focus, blur } = useFieldDraft(`${value}`);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<number | undefined>(undefined);
  const sent = useRef(value);
  const beforeEditing = useRef<number | undefined>(undefined);
  const typed = Number.parseFloat(draft);

  useEffect(() => {
    sent.current = value;
  }, [value]);

  const cancel = () => {
    clearTimeout(timer.current);
    pending.current = undefined;
  };
  const commit = (next: number) => {
    cancel();
    if (next === sent.current) return onDraft?.(undefined);
    beforeEditing.current ??= sent.current;
    sent.current = next;
    onCommit(next);
  };

  return {
    text: draft,
    number: Number.isNaN(typed) ? value : clampToRange(typed, min, max),
    focus() {
      beforeEditing.current = undefined;
      focus();
    },
    change(text: string, next: number) {
      // The input adds separators to large numbers when the person leaves it.
      setDraft(text.replaceAll(",", ""));
      cancel();
      if (Number.isNaN(next) || next < min || next > max) return;
      if (delay === 0) return commit(next);
      onDraft?.(next);
      pending.current = next;
      timer.current = setTimeout(() => commit(next), delay);
    },
    slide(next: number) {
      setDraft(`${next}`);
      onDraft?.(next);
    },
    commit,
    blur() {
      const outside = typed < min || typed > max;
      if (!Number.isNaN(typed) && !outside) {
        blur(pending.current !== undefined);
        if (pending.current !== undefined) commit(pending.current);
        return;
      }
      // An empty field is no edit. It also takes back what was saved on the way to emptying it.
      const next = outside ? clampToRange(typed, min, max) : (beforeEditing.current ?? sent.current);
      blur(true);
      setDraft(`${next}`);
      commit(next);
    },
  };
};
