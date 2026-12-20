import { MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import type { ReferenceSearch, ReferenceSuggestion } from "./reference-context";

export class ReferenceOption extends MenuOption {
  suggestion: ReferenceSuggestion;
  constructor(suggestion: ReferenceSuggestion) {
    super(suggestion.id);
    this.suggestion = suggestion;
  }
}

const groupOptions = (options: Iterable<ReferenceOption>, order: Map<string, ReferenceOption[]>) => {
  // Keep navigation and the visual order identical, including when a page adds to an earlier group.
  // A group keeps the place where it first appeared, so later sources never push visible rows down.
  for (const group of order.values()) group.length = 0;
  for (const option of options) {
    const name = option.suggestion.group ?? option.suggestion.description;
    const group = order.get(name) ?? [];
    group.push(option);
    order.set(name, group);
  }
  return [...order.values()].flat();
};

export interface ReferenceResults {
  query: string;
  options: ReferenceOption[];
  pending: boolean;
  more?: () => void;
}

export const searchReferences = (
  query: string,
  search: ReferenceSearch,
  signal: AbortSignal,
  setResults: (results: ReferenceResults) => void,
) => {
  const options = new Map<string, ReferenceOption>();
  // Keep a row's option while partial results arrive so the highlight stays on it.
  const made = new Map<string, ReferenceOption>();
  const optionFor = (item: ReferenceSuggestion) => {
    const known = made.get(item.id);
    if (known) {
      known.suggestion = item;
      return known;
    }
    const option = new ReferenceOption(item);
    made.set(item.id, option);
    return option;
  };
  const order = new Map<string, ReferenceOption[]>();
  const seenPages = new Set<string>();
  let loading = false;
  const fetchPage = async (cursors?: ReadonlyMap<string, string>) => {
    if (loading || signal.aborted) return;
    loading = true;
    const next = new Map<string, string>();
    const earlier = [...options.values()];
    // Show each source as it answers. The settled page replaces these rows.
    const progress = (partial: ReferenceSuggestion[]) => {
      if (signal.aborted) return;
      const shown = new Map(earlier.map((option) => [option.key, option]));
      for (const item of partial) if (!shown.has(item.id)) shown.set(item.id, optionFor(item));
      setResults({ query, pending: shown.size === 0, options: groupOptions(shown.values(), order) });
    };
    const items = await search(query, signal, { cursors, next, progress }).catch(() => []);
    loading = false;
    if (signal.aborted) return;
    for (const item of items) if (!options.has(item.id)) options.set(item.id, optionFor(item));
    const key = JSON.stringify([...next]);
    const more = next.size && !seenPages.has(key) ? () => void fetchPage(next) : undefined;
    seenPages.add(key);
    setResults({ query, pending: false, options: groupOptions(options.values(), order), more });
  };
  return fetchPage();
};
