import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import "./palette.css";
import type { KeyboardEvent, ReactNode, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_PALETTE_ASSET_LIMIT,
  type FilterPaletteEntriesOptions,
  filterPaletteEntries,
  getPaletteEffectiveQuery,
  type PaletteMode,
  type PaletteSearchEntry,
  resolvePaletteMode,
} from "@/components/command-palette/palette-filter";
import { PaletteList } from "@/components/command-palette/palette-list";
import { SearchModalContent } from "@/components/overlays/search-modal-content";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";

export type { FilterPaletteEntriesOptions, PaletteMode, PaletteSearchEntry };
export { DEFAULT_PALETTE_ASSET_LIMIT, filterPaletteEntries };

export interface PaletteEntry extends PaletteSearchEntry {
  description?: ReactNode;
  icon?: ReactNode;
  shortcut?: ReactNode;
  endContent?: ReactNode;
  group?: string;
  isSelected?: boolean;
  onActivate: () => void;
}

export interface PaletteState<T extends PaletteEntry> {
  query: string;
  mode?: string;
  activeIndex: number;
  entries: T[];
}

export interface PaletteEscapeContext<T extends PaletteEntry> extends PaletteState<T> {
  activeEntry: T | null;
  entryCount: number;
  setQuery: (query: string) => void;
  setActiveIndex: (index: SetStateAction<number>) => void;
  runActiveEntry: () => void;
  closePalette: () => void;
}

export type PaletteStateValue<T extends PaletteEntry, TValue> = TValue | ((state: PaletteState<T>) => TValue);

export interface PaletteProps<T extends PaletteEntry = PaletteEntry> {
  open: boolean;
  label?: string;
  /** Fill the viewport, with a scrollable results area. */
  fullScreen?: boolean;
  /** Focus the dialog instead of opening a touch keyboard when false. */
  searchAutoFocus?: boolean;
  entries: T[];
  initialQuery?: string;
  initialActiveIndex?: number;
  mode?: string;
  modes?: PaletteMode[];
  resetKey?: unknown;
  inputIcon?: PaletteStateValue<T, ReactNode>;
  placeholder?: PaletteStateValue<T, string>;
  emptyLabel?: string;
  footerStart?: ReactNode;
  footerEnd?: ReactNode;
  filterEntries?: (entries: T[], query: string, mode?: string) => T[];
  onActiveEntryChange?: (entry: T | null, index: number) => void;
  onQueryChange?: (query: string) => void;
  onClose: () => void;
  onEscape?: (ctx: PaletteEscapeContext<T>) => boolean | undefined;
}

const resolveStateValue = <T extends PaletteEntry, TValue>(
  value: PaletteStateValue<T, TValue> | undefined,
  state: PaletteState<T>,
  fallback: TValue,
) => {
  if (typeof value === "function") {
    return (value as (state: PaletteState<T>) => TValue)(state);
  }

  return value ?? fallback;
};

export const Palette = <T extends PaletteEntry>(props: PaletteProps<T>) => {
  const {
    open,
    label = "Command palette",
    fullScreen = false,
    searchAutoFocus = true,
    entries,
    initialQuery = "",
    initialActiveIndex = 0,
    mode,
    modes,
    resetKey = "default",
    inputIcon,
    placeholder,
    emptyLabel = "No results.",
    footerStart,
    footerEnd,
    filterEntries,
    onActiveEntryChange,
    onQueryChange,
    onClose,
    onEscape,
  } = props;
  const container = useUiPortalContainer();
  const scoped = useScopedOpen({
    open,
    onOpenChange: ({ open }: { open: boolean }) => {
      if (!open) onClose();
    },
  });
  const getFilteredEntries = (value: string) => {
    const entryMode = mode ?? resolvePaletteMode(value, modes);
    return filterEntries
      ? filterEntries(entries, value, entryMode)
      : filterPaletteEntries(entries, {
          query: value,
          mode: entryMode,
          getEffectiveQuery: (search) => getPaletteEffectiveQuery(search, modes, entryMode),
        });
  };
  const [searchState, setSearchState] = useState<{ query: string; activeId: string | null }>(() => ({
    query: initialQuery,
    activeId: getFilteredEntries(initialQuery)[initialActiveIndex]?.id ?? null,
  }));
  const { query, activeId } = searchState;
  const [setup, setSetup] = useState({ open: false, resetKey });
  const inputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Reset while rendering, not in an effect, so the first open render already highlights
  // the initial entry and listeners never see the previous session's entry.
  const shouldReset = setup.open !== open || setup.resetKey !== resetKey;
  if (shouldReset) {
    setSetup({ open, resetKey });
    if (open) {
      setSearchState({
        query: initialQuery,
        activeId: getFilteredEntries(initialQuery)[initialActiveIndex]?.id ?? null,
      });
    }
  }
  const activeMode = mode ?? resolvePaletteMode(query, modes);
  const filteredEntries = getFilteredEntries(query);
  // Entries can arrive or reorder while the palette is open. Keep the highlight on the
  // same entry instead of previewing a different theme at its previous row number.
  const activeIndex = Math.max(
    filteredEntries.findIndex((entry) => entry.id === activeId),
    0,
  );
  const activeEntry = filteredEntries[activeIndex] ?? null;
  if (!shouldReset && (activeEntry?.id ?? null) !== activeId) {
    setSearchState({ ...searchState, activeId: activeEntry?.id ?? null });
  }
  const setActiveIndex = (index: SetStateAction<number>) => {
    setSearchState((current) => {
      const currentEntries = getFilteredEntries(current.query);
      const currentIndex = Math.max(
        currentEntries.findIndex((entry) => entry.id === current.activeId),
        0,
      );
      const nextIndex = typeof index === "function" ? index(currentIndex) : index;
      return { ...current, activeId: currentEntries[nextIndex]?.id ?? null };
    });
  };
  const state: PaletteState<T> = { query, mode: activeMode, activeIndex, entries: filteredEntries };
  const resolvedInputIcon = resolveStateValue(inputIcon, state, null);
  const resolvedPlaceholder = resolveStateValue(placeholder, state, "Search");

  const setQuery = (nextQuery: string) => {
    setSearchState({ query: nextQuery, activeId: null });
    onQueryChange?.(nextQuery);
  };

  const runActiveEntry = () => {
    activeEntry?.onActivate();
  };

  const closePalette = () => {
    onClose();
  };

  useEffect(() => {
    if (!setup.open || !searchAutoFocus) return;

    const timeout = setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      const length = input.value.length;
      input.setSelectionRange(length, length);
    }, 0);
    return () => clearTimeout(timeout);
  }, [setup, searchAutoFocus]);

  const activeEntryId = activeEntry?.id;
  // Callers rebuild entries and callbacks on every render. Report only a real change of the
  // highlighted entry, so a listener that updates state cannot start a render loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the entry and callback change identity on every render
  useEffect(() => {
    onActiveEntryChange?.(activeEntry, activeIndex);
  }, [activeEntryId, activeIndex]);

  const handleEscape = () => {
    const handled = onEscape?.({
      ...state,
      activeEntry,
      entryCount: filteredEntries.length,
      setQuery,
      setActiveIndex,
      runActiveEntry,
      closePalette,
    });
    if (handled) return;

    if (query.length > 0) {
      setQuery("");
      setActiveIndex(0);
      return;
    }

    closePalette();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, Math.max(filteredEntries.length - 1, 0)));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      runActiveEntry();
      return;
    }
  };

  return (
    <Dialog
      open={scoped.open}
      container={container}
      onOpenChange={(nextOpen, details) => {
        if (nextOpen) return;
        if (details.reason === "escape-key") {
          details.cancel();
          handleEscape();
        } else scoped.onOpenChange?.({ open: false });
      }}
    >
      <DialogBackdrop className="pstdio-command-palette-backdrop" />
      <DialogContent
        ref={contentRef}
        aria-label={label}
        initialFocus={() => (searchAutoFocus ? inputRef.current : contentRef.current)}
        className="pstdio-command-palette"
        data-fullscreen={fullScreen || undefined}
      >
        <SearchModalContent
          searchValue={query}
          searchPlaceholder={resolvedPlaceholder}
          searchIcon={resolvedInputIcon}
          searchInputRef={inputRef}
          showCloseButton
          footerStart={footerStart}
          footerEnd={footerEnd}
          scrollAreaProps={{
            maxH: "var(--palette-results-height)",
            className: "palette-results",
            showHorizontalScrollbar: false,
            viewportRef: scrollRef,
            viewportProps: { style: { overflowAnchor: "none" } },
          }}
          onSearchChange={(nextQuery) => {
            setQuery(nextQuery);
            setActiveIndex(0);
          }}
          onSearchKeyDown={handleKeyDown}
        >
          <PaletteList
            entries={filteredEntries}
            activeIndex={activeIndex}
            emptyLabel={emptyLabel}
            onHover={setActiveIndex}
            scrollRef={scrollRef}
          />
        </SearchModalContent>
      </DialogContent>
    </Dialog>
  );
};
