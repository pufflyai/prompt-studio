import { useLocaleContext } from "@chakra-ui/react";
import { type FocusEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

export type RovingOrientation = "horizontal" | "vertical" | "both";

/** PageUp and PageDown move ten items, as UI SDK lists do. */
export const ROVING_PAGE_SIZE = 10;

/** A pause this long ends a type-ahead query, as in UI SDK. */
export const TYPEAHEAD_TIMEOUT_MS = 500;

export interface RovingMoveInput {
  key: string;
  /** The current item, or -1 when none has focus yet. */
  index: number;
  count: number;
  orientation?: RovingOrientation;
  dir?: "ltr" | "rtl";
  /** Wrap from the last item to the first with the arrows. */
  loop?: boolean;
  /** Items per row in a grid. ArrowUp and ArrowDown then move a whole row. */
  columns?: number;
  /** Enables PageUp and PageDown. */
  pageSize?: number;
  isDisabled?: (index: number) => boolean;
}

const nearestEnabled = (from: number, step: number, count: number, isDisabled?: (index: number) => boolean) => {
  for (let index = from; index >= 0 && index < count; index += step) if (!isDisabled?.(index)) return index;
  return undefined;
};

const arrowStep = (key: string, orientation: RovingOrientation, dir: "ltr" | "rtl", columns?: number) => {
  const horizontal = columns !== undefined || orientation !== "vertical";
  const vertical = columns !== undefined || orientation !== "horizontal";
  const forward = dir === "rtl" ? -1 : 1;
  if (horizontal && key === "ArrowRight") return forward;
  if (horizontal && key === "ArrowLeft") return -forward;
  if (vertical && key === "ArrowDown") return columns ?? 1;
  if (vertical && key === "ArrowUp") return -(columns ?? 1);
  return 0;
};

const pageTarget = (
  key: string,
  index: number,
  count: number,
  pageSize: number,
  isDisabled?: (at: number) => boolean,
) => {
  const step = key === "PageDown" ? 1 : -1;
  const target = Math.min(count - 1, Math.max(0, index + step * pageSize));
  return nearestEnabled(target, -step, count, isDisabled) ?? nearestEnabled(target, step, count, isDisabled);
};

const arrowTarget = (input: RovingMoveInput, step: number) => {
  const { index, count, loop = false, columns, isDisabled } = input;
  if (index < 0) return nearestEnabled(step > 0 ? 0 : count - 1, step > 0 ? 1 : -1, count, isDisabled);
  // A grid stops at its edges; wrapping a row would land in an unrelated column.
  const wraps = loop && columns === undefined;
  for (let distance = 1; distance <= count; distance++) {
    const next = index + step * distance;
    if (!wraps && (next < 0 || next >= count)) return undefined;
    const wrapped = ((next % count) + count) % count;
    if (wrapped === index) return undefined;
    if (!isDisabled?.(wrapped)) return wrapped;
  }
  return undefined;
};

/** The index a navigation key moves focus to, or undefined when the key does not move it. */
export const getRovingTarget = (input: RovingMoveInput) => {
  const { key, index, count, orientation = "horizontal", dir = "ltr", columns, pageSize, isDisabled } = input;
  if (count === 0) return undefined;
  if (key === "Home") return nearestEnabled(0, 1, count, isDisabled);
  if (key === "End") return nearestEnabled(count - 1, -1, count, isDisabled);
  if (pageSize && (key === "PageDown" || key === "PageUp")) return pageTarget(key, index, count, pageSize, isDisabled);
  const step = arrowStep(key, orientation, dir, columns);
  return step === 0 ? undefined : arrowTarget(input, step);
};

interface TypeaheadKey {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/** Whether a key press can join a type-ahead query. Space only joins a query that has started. */
export const isTypeaheadKey = (event: TypeaheadKey, query: string) =>
  !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1 && (event.key !== " " || query !== "");

export interface TypeaheadState {
  query: string;
  at: number;
}

export const appendTypeahead = (state: TypeaheadState, key: string, now: number, timeout = TYPEAHEAD_TIMEOUT_MS) => ({
  query: now - state.at > timeout ? key : state.query + key,
  at: now,
});

const normalizeLabel = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()
    .trimStart();

/**
 * The next item whose label starts with the query. Repeating one character steps through the items that start with
 * it; a longer query may keep the current item.
 */
export const findTypeaheadMatch = (
  labels: readonly (string | undefined)[],
  query: string,
  index: number,
  isDisabled?: (index: number) => boolean,
) => {
  const normalized = normalizeLabel(query);
  if (!normalized) return undefined;
  const repeated = [...normalized].every((character) => character === normalized[0]);
  const search = repeated ? normalized[0]! : normalized;
  const start = repeated ? index + 1 : Math.max(index, 0);
  for (let offset = 0; offset < labels.length; offset++) {
    const candidate = (start + offset) % labels.length;
    const label = labels[candidate];
    if (label !== undefined && !isDisabled?.(candidate) && normalizeLabel(label).startsWith(search)) return candidate;
  }
  return undefined;
};

/** Holds a type-ahead query across key presses. */
export const useTypeahead = () => {
  const state = useRef<TypeaheadState>({ query: "", at: 0 });
  const type = (event: TypeaheadKey) => {
    const now = Date.now();
    const current = now - state.current.at > TYPEAHEAD_TIMEOUT_MS ? "" : state.current.query;
    if (!isTypeaheadKey(event, current)) return undefined;
    state.current = appendTypeahead(state.current, event.key, now);
    return state.current.query;
  };
  /** Whether a query is in progress, so a space would join it. */
  const active = () => state.current.query !== "" && Date.now() - state.current.at <= TYPEAHEAD_TIMEOUT_MS;
  return Object.assign(type, { active });
};

const focusLost = () => {
  const document = globalThis.document;
  return !document?.activeElement || document.activeElement === document.body;
};

/** The item that takes focus after `removed`: the next one that remains, else the previous one. */
export const findRecoveryTarget = (
  previous: readonly string[],
  current: readonly string[],
  removed: string,
  isDisabled?: (id: string) => boolean,
) => {
  const remaining = new Set(current.filter((id) => !isDisabled?.(id)));
  const index = previous.indexOf(removed);
  // Only an item that was just removed has a place to recover from.
  if (index < 0) return undefined;
  const after = previous.slice(index + 1).find((id) => remaining.has(id));
  if (after) return after;
  return previous
    .slice(0, index)
    .reverse()
    .find((id) => remaining.has(id));
};

export interface UseRovingFocusOptions {
  ids: readonly string[];
  /** The item that holds the tab stop until someone focuses one, such as the selected tab. */
  selectedId?: string | null;
  orientation?: RovingOrientation;
  loop?: boolean;
  columns?: number;
  pageSize?: number;
  isDisabled?: (id: string) => boolean;
  /** Text that type-ahead matches. Leave it out to turn type-ahead off. */
  getLabel?: (id: string) => string | undefined;
  /** Runs after a key moves focus, for groups where selection follows focus. */
  onMove?: (id: string) => void;
}

/**
 * Gives a group one Tab stop and moves focus inside it with the arrows, Home, End, PageUp, PageDown and type-ahead.
 * Arrows follow the locale direction, disabled items are skipped, and removing the focused item moves focus to a
 * neighbour instead of the page body.
 */
export const useRovingFocus = <T extends HTMLElement = HTMLElement>(options: UseRovingFocusOptions) => {
  const { ids, selectedId, orientation, loop, columns, pageSize, isDisabled, getLabel, onMove } = options;
  const { dir } = useLocaleContext();
  const elements = useRef(new Map<string, T>());
  const previousIds = useRef(ids);
  // Whether focus is on an item. Moving to another element clears it; removing the focused item does not.
  const focusInside = useRef(false);
  const typeahead = useTypeahead();
  const [focusedId, setFocusedId] = useState<string>();
  const enabled = (id: string | null | undefined): id is string => Boolean(id && ids.includes(id) && !isDisabled?.(id));
  const tabStopId = [focusedId, selectedId].find(enabled) ?? ids.find((id) => enabled(id));

  const focusItem = (id: string) => {
    setFocusedId(id);
    elements.current.get(id)?.focus();
  };

  useLayoutEffect(() => {
    const previous = previousIds.current;
    previousIds.current = ids;
    if (!focusInside.current || !focusedId || ids.includes(focusedId) || !focusLost()) return;
    const target = findRecoveryTarget(previous, ids, focusedId, isDisabled);
    if (target) focusItem(target);
    else focusInside.current = false;
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return undefined;
    const index = ids.indexOf(id);
    const disabledAt = (at: number) => !enabled(ids[at]);
    let target = getRovingTarget({
      key: event.key,
      index,
      count: ids.length,
      orientation,
      dir,
      loop,
      columns,
      pageSize,
      isDisabled: disabledAt,
    });
    if (target === undefined && getLabel && !event.shiftKey) {
      const query = typeahead(event);
      // A key that joined a query is the query's, even when focus stays: a space in "my d" must not press the item.
      if (query !== undefined) event.preventDefault();
      if (query !== undefined)
        target = findTypeaheadMatch(
          ids.map((entry) => getLabel(entry)),
          query,
          index,
          disabledAt,
        );
    }
    if (target === undefined || target === index) return undefined;
    event.preventDefault();
    const targetId = ids[target]!;
    focusItem(targetId);
    onMove?.(targetId);
    return targetId;
  };

  return {
    tabStopId,
    focusItem,
    handleKeyDown,
    getItemProps: (id: string) => ({
      ref: (element: T | null) => {
        if (!element) return;
        elements.current.set(id, element);
        return () => {
          if (elements.current.get(id) === element) elements.current.delete(id);
        };
      },
      tabIndex: id === tabStopId ? 0 : -1,
      onFocus: () => {
        focusInside.current = true;
        setFocusedId(id);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.relatedTarget) return;
        focusInside.current = false;
        // Focus left the group: the Tab stop goes back to the selected item, which may change while away.
        if (![...elements.current.values()].includes(event.relatedTarget as T)) setFocusedId(undefined);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKeyDown(event, id),
    }),
  };
};
