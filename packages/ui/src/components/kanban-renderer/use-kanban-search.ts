import { useDeferredValue, useState } from "react";
import type { CollectionPageControl } from "../collection-view/collection-page";

export const useKanbanSearch = (page?: Pick<CollectionPageControl, "request" | "displayed" | "onSearchChange">) => {
  const [localSearch, setLocalSearch] = useState("");
  const search = page?.request.search ?? localSearch;
  const setSearch = page?.onSearchChange ?? setLocalSearch;
  // Only local filtering needs to lag typing. A provider already filtered the displayed rows
  // and computed their counts, so the label and highlights must use that page's search.
  const deferredLocalSearch = useDeferredValue(localSearch);
  const resultSearch = page?.displayed?.search ?? page?.request.search ?? deferredLocalSearch;
  return { search, setSearch, resultSearch };
};
