import { createContext } from "react";

export interface ReferenceSuggestion {
  id: string;
  label: string;
  description: string;
  select(): string;
}
export type ReferenceSearch = (query: string, signal: AbortSignal) => Promise<ReferenceSuggestion[]>;
export const ReferenceSearchContext = createContext<ReferenceSearch | undefined>(undefined);
