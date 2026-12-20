import { createContext, type ReactNode } from "react";

export interface ReferenceSuggestion {
  id: string;
  label: string;
  description: string;
  group?: string;
  icon?: string;
  rowIcon?: ReactNode;
  detail?: string;
  target?: string;
  shorthand?: string;
  select(prefix: string, query?: string): string;
}
export type ReferenceSearch = (
  query: string,
  signal: AbortSignal,
  page?: {
    cursors?: ReadonlyMap<string, string>;
    next: Map<string, string>;
    /** Shows suggestions while slower sources are still searching. */
    progress?(suggestions: ReferenceSuggestion[]): void;
  },
) => Promise<ReferenceSuggestion[]>;
export interface ReferencePick {
  offset: number;
  text: string;
  icon?: string;
  label?: string;
  target?: string;
}
export type ReferencePicks = (text: string) => ReferencePick[];
export const ReferenceSearchContext = createContext<
  | {
      search: ReferenceSearch;
      picks?: ReferencePicks;
      openReference?(target: string): void;
      syncBadges?(text: string, badges: ReferencePick[]): void;
      prune(text: string): void;
      beforePaste?(offset: number): void;
      recall?(prompt: string): string;
    }
  | undefined
>(undefined);
