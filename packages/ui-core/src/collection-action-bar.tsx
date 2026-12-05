import { Input } from "@ui-sdk/react/input";
import { Search, X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
  type CollectionMenu,
  CollectionMenuAction,
  FilterButton,
  type FilterButtonProps,
} from "./components/filter-button";
import { IconButton } from "./components/icon-button";

interface CollectionSearch {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  resultLabel?: string;
}

export interface CollectionActionBarProps {
  label: string;
  leading?: ReactNode;
  search: CollectionSearch;
  filter?: FilterButtonProps;
  display?: CollectionMenu;
  actions?: ReactNode;
}

const CollectionSearchField = ({ label, value, onChange, placeholder, resultLabel }: CollectionSearch) => {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focus = useRef<"field" | "trigger">(null);
  const shown = open || Boolean(value);

  useLayoutEffect(() => {
    if (shown && focus.current === "field") field.current?.focus();
    if (!shown && focus.current === "trigger") trigger.current?.focus();
    focus.current = null;
  }, [shown]);

  const close = () => {
    focus.current = "trigger";
    onChange("");
    setOpen(false);
  };

  if (!shown) {
    return (
      <IconButton
        ref={trigger}
        className="pstdio-collection-action"
        aria-label={label}
        aria-expanded={false}
        onClick={() => {
          focus.current = "field";
          setOpen(true);
        }}
      >
        <Search aria-hidden="true" />
      </IconButton>
    );
  }

  return (
    <search
      className="pstdio-collection-search"
      onBlur={(event) => {
        if (!value && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search aria-hidden="true" data-pstdio-icon="base" />
      <Input
        ref={field}
        aria-label={label}
        placeholder={placeholder ?? "Search…"}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
      />
      {value && resultLabel && <span>{resultLabel}</span>}
      <IconButton className="pstdio-collection-search-close" aria-label="Close search" onClick={close}>
        <X aria-hidden="true" />
      </IconButton>
    </search>
  );
};

export const CollectionActionBar = ({ label, leading, search, filter, display, actions }: CollectionActionBarProps) => (
  <section aria-label={label} className="pstdio-collection-action-bar">
    {leading && <div className="pstdio-collection-leading">{leading}</div>}
    <CollectionSearchField {...search} />
    {filter && <FilterButton {...filter} />}
    {display && <CollectionMenuAction menu={display} type="display" />}
    {actions && <div className="pstdio-collection-actions">{actions}</div>}
  </section>
);
