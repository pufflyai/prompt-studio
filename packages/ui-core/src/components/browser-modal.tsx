import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandItemText,
  CommandList,
  CommandShortcut,
} from "@ui-sdk/react/command";
import { DialogClose, DialogShortcut, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { IconButtonTooltip } from "./icon-button";
import { SearchDialog, SearchDialogSurface } from "./search-dialog";

type Shortcut = ComponentProps<typeof CommandShortcut>["shortcut"];

export interface BrowserModalItem {
  id: string;
  label: string;
  icon?: ReactNode;
  detail?: string;
  keywords?: readonly string[];
  shortcut?: Shortcut;
  disabled?: boolean;
}

export interface BrowserModalProps {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: { label: string; shortcut?: ComponentProps<typeof DialogTrigger>["shortcut"] };
  searchLabel: string;
  placeholder?: string;
  emptyMessage?: string;
  groups: readonly { label: string; items: readonly BrowserModalItem[] }[];
  onSelect: (item: BrowserModalItem) => void;
}

export const BrowserModal = ({
  title,
  open,
  onOpenChange,
  trigger,
  searchLabel,
  placeholder = "Search…",
  emptyMessage = "No results found.",
  groups,
  onSelect,
}: BrowserModalProps) => {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  return (
    <SearchDialog open={open} query={query} onClearQuery={() => setQuery("")} onOpenChange={onOpenChange}>
      {trigger && (
        <DialogTrigger shortcut={trigger.shortcut} className="pstdio-browser-trigger">
          {trigger.label} {trigger.shortcut && <DialogShortcut />}
        </DialogTrigger>
      )}
      <SearchDialogSurface className="pstdio-browser-modal" initialFocus={() => search.current}>
        <DialogTitle className="pstdio-browser-title">{title}</DialogTitle>
        <Command autoHighlight query={query} onQueryChange={setQuery}>
          <header className="pstdio-search-header pstdio-browser-search">
            <Search aria-hidden="true" data-pstdio-icon="base" />
            <CommandInput ref={search} aria-label={searchLabel} placeholder={placeholder} />
            <IconButtonTooltip label="Close browser">
              <DialogClose className="pstdio-browser-close">
                <X aria-hidden="true" data-pstdio-icon="base" />
              </DialogClose>
            </IconButtonTooltip>
          </header>
          <CommandList>
            {groups.map(({ label, items }) => (
              <CommandGroup key={label}>
                <CommandGroupLabel>{label}</CommandGroupLabel>
                {items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={item.id}
                    label={item.label}
                    keywords={item.keywords ? [...item.keywords] : undefined}
                    disabled={item.disabled}
                    shortcut={item.shortcut}
                    onSelect={() => {
                      onSelect(item);
                      onOpenChange(false);
                    }}
                  >
                    {item.icon && <CommandItemIcon>{item.icon}</CommandItemIcon>}
                    <CommandItemText />
                    {item.detail && (
                      <span className="pstdio-browser-detail" aria-hidden="true">
                        {item.detail}
                      </span>
                    )}
                    {item.shortcut && <CommandShortcut />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <CommandEmpty>{emptyMessage}</CommandEmpty>
        </Command>
        <footer className="pstdio-search-footer pstdio-browser-footer">
          <span>
            <kbd>
              <ArrowUp aria-label="Up" />
              <ArrowDown aria-label="Down" />
            </kbd>{" "}
            Navigate
          </span>
          <span>
            <kbd>
              <CornerDownLeft aria-label="Enter" />
            </kbd>{" "}
            Select
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </footer>
      </SearchDialogSurface>
    </SearchDialog>
  );
};
