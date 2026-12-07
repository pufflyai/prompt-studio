// Edit in place. Enter or blur commits, and Escape discards the draft.
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import "./planner-timeline.css";

interface InlineEditProps {
  value: string;
  label: string;
  color?: string;
  onSave: (value: string) => Promise<unknown>;
}

const useInlineEdit = (props: InlineEditProps, type: "text" | "date", selectOnFocus?: boolean) => {
  const { value, onSave } = props;
  const [optimistic, setOptimistic] = useState<{ source: string; value: string }>();
  const previewValue = optimistic?.source === value ? optimistic.value : value;
  const [edit, setEdit] = useState<{ source: string; draft: string }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  const returnFocus = useRef(false);
  const editing = edit !== undefined;
  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      if (selectOnFocus) inputRef.current?.select();
    } else if (returnFocus.current) previewRef.current?.focus();
    returnFocus.current = false;
  }, [editing, selectOnFocus]);

  const begin = () => {
    active.current = true;
    setEdit({ source: value, draft: type === "text" ? previewValue : value });
  };
  const draft = edit?.source === value ? edit.draft : value;
  const finish = (save: boolean, keyboard = false) => {
    if (!active.current) return;
    active.current = false;
    returnFocus.current = keyboard;
    setEdit(undefined);
    const next = draft.trim();
    if (!save || next === value || (type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(next))) return;
    const result = { source: value, value: next };
    if (type === "text") setOptimistic(result);
    void onSave(next).catch(() => {
      setOptimistic((current) => (current === result ? undefined : current));
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === "Enter", true);
  };
  return { begin, draft, editing, finish, inputRef, onKeyDown, previewRef, previewValue, setEdit };
};

interface InlineTextProps extends InlineEditProps {
  placeholder?: string;
  selectOnFocus?: boolean;
}

export function InlineText(props: InlineTextProps) {
  const { label, placeholder, color, value } = props;
  const edit = useInlineEdit(props, "text", props.selectOnFocus);
  if (!edit.editing) {
    return (
      <Button
        ref={edit.previewRef}
        className="planner-inline-edit-trigger"
        data-size="2xs"
        data-variant="ghost"
        style={{ color }}
        aria-label={`Edit ${label}`}
        onClick={edit.begin}
      >
        {edit.previewValue || placeholder}
      </Button>
    );
  }
  return (
    <Input
      ref={edit.inputRef}
      className="planner-inline-edit-input"
      data-size="2xs"
      aria-label={label}
      value={edit.draft}
      placeholder={placeholder}
      onChange={(event) => edit.setEdit({ source: value, draft: event.target.value })}
      onBlur={() => edit.finish(true)}
      onKeyDown={edit.onKeyDown}
    />
  );
}

interface InlineDateProps extends InlineEditProps {
  display: string;
}

export function InlineDate(props: InlineDateProps) {
  const { value, display, label, color } = props;
  const edit = useInlineEdit(props, "date");
  if (!edit.editing) {
    return (
      <Button
        ref={edit.previewRef}
        className="planner-inline-edit-trigger"
        data-size="2xs"
        data-variant="ghost"
        aria-label={`Change ${label}`}
        style={{ color }}
        onClick={edit.begin}
      >
        {display}
      </Button>
    );
  }
  return (
    <Input
      type="date"
      ref={edit.inputRef}
      className="planner-inline-date-input"
      data-size="2xs"
      aria-label={label}
      value={edit.draft}
      onChange={(event) => edit.setEdit({ source: value, draft: event.target.value })}
      onBlur={() => edit.finish(true)}
      onKeyDown={edit.onKeyDown}
    />
  );
}
