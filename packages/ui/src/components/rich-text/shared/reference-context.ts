import { createContext } from "react";

export interface ReferenceSuggestion {
  id: string;
  label: string;
  description: string;
  group?: string;
  icon?: string;
  shorthand?: string;
  select(prefix: string, query?: string): string;
}
export type ReferenceSearch = (
  query: string,
  signal: AbortSignal,
  page?: { cursors?: ReadonlyMap<string, string>; next: Map<string, string> },
) => Promise<ReferenceSuggestion[]>;
export const ReferenceSearchContext = createContext<
  | {
      search: ReferenceSearch;
      prune(text: string): void;
      beforePaste?(offset: number): void;
      recall?(prompt: string): string;
    }
  | undefined
>(undefined);
