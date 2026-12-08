/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import { isComposing } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { useLayoutEffect, useRef, useState } from "react";

export const dataTableEditControl = css({
  inlineSize: "100%",
  minInlineSize: 0,
  blockSize: "var(--pstdio-control-height-compact)",
  justifyContent: "flex-start",
  paddingInline: "var(--ui-spacing)",
  fontSize: "inherit",
  fontWeight: "var(--pstdio-font-normal)",
  color: "var(--ui-foreground)",
});

export interface DataTableEditCellProps {
  value: string;
  label: string;
  onCommit: (value: string) => void;
}

export const DataTableEditCell = ({ value, label, onCommit }: DataTableEditCellProps) => {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (editing) {
      field.current?.focus();
      field.current?.select();
    } else if (restoreFocus.current) {
      trigger.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing]);

  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
    setEditing(false);
  };

  return editing ? (
    <Input
      ref={field}
      aria-label={label}
      css={dataTableEditControl}
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent) || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        event.stopPropagation();
        restoreFocus.current = true;
        if (event.key === "Escape") setEditing(false);
        else commit();
      }}
    />
  ) : (
    <Button
      ref={trigger}
      className="pstdio-action-quiet"
      css={dataTableEditControl}
      aria-label={label}
      title={value}
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      <span css={{ overflow: "hidden", textOverflow: "ellipsis" }}>{value}</span>
    </Button>
  );
};
