import { createContext } from "react";

export interface ReferenceSuggestion {
  id: string;
  label: string;
  description: string;
  exact?: boolean;
  select(prefix: string): string;
}
export type ReferenceSearch = (query: string, signal: AbortSignal) => Promise<ReferenceSuggestion[]>;
export const ReferenceSearchContext = createContext<{ search: ReferenceSearch; prune(text: string): void } | undefined>(
  undefined,
);
