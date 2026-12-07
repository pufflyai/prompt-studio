import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import "./collection-view-bar.css";

export interface ViewSearchFieldProps {
  value: string;
  onValueChange: (value: string) => void;
  /** How many rows or cards match, such as "4 of 10". Shown while the field has text. */
  resultLabel?: string;
}

/** Starts as an icon button. Escape or the clear button empties it and folds it back. */
export const ViewSearchField = (props: ViewSearchFieldProps) => {
  const { value, onValueChange, resultLabel } = props;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    onValueChange("");
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };

  if (!open && !value) {
    return (
      <Tooltip content="Search">
        <Button
          ref={trigger}
          aria-label="Search this view"
          data-variant="ghost"
          data-size="2xs"
          onClick={() => setOpen(true)}
        >
          <Search size={16} aria-hidden />
        </Button>
      </Tooltip>
    );
  }

  return (
    <search
      data-testid="view-search-field"
      className="pstdio-view-search"
      onBlur={(event) => {
        if (!value && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search size={12} aria-hidden />
      <Input
        autoFocus
        aria-label="Search this view"
        value={value}
        placeholder="Search…"
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      />
      {value && resultLabel ? <span className="pstdio-view-search-count">{resultLabel}</span> : null}
      <Button aria-label="Close search" data-variant="ghost" data-size="2xs" onClick={close}>
        <X size={11} aria-hidden />
      </Button>
    </search>
  );
};
