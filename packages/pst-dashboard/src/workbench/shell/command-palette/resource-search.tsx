import { Palette } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchResourceSearchRequest } from "../../model";
import { WorkbenchIcon } from "../shared/icon";
import { WorkbenchPaletteSurface } from "./palette-surface";
import { createWorkbenchResourcePaletteEntries } from "./resource-palette";

interface WorkbenchResourceSearchProps {
  workbench: WorkbenchCore;
  request: WorkbenchResourceSearchRequest;
  onClose(): void;
}

export const WorkbenchResourceSearch = (props: WorkbenchResourceSearchProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, request, onClose } = props;
  const [search, setSearch] = useState(() => ({ request, query: "", resources: request.list("") }));
  const query = search.request === request ? search.query : "";
  if (search.request !== request) setSearch({ request, query: "", resources: request.list("") });
  useEffect(() => {
    const refresh = () =>
      setSearch((current) =>
        current.request === request ? { ...current, resources: request.list(current.query) } : current,
      );
    const unsubscribe = request.subscribe?.(refresh);
    // Catch source changes between the first render and subscription setup.
    refresh();
    return unsubscribe;
  }, [request]);
  const entries = createWorkbenchResourcePaletteEntries({
    workbench,
    query,
    resources: search.request === request ? search.resources : [],
    onClose,
  });
  return (
    <WorkbenchPaletteSurface>
      <Palette
        open
        resetKey={request}
        label={request.label}
        entries={entries}
        placeholder={request.placeholder}
        inputIcon={<WorkbenchIcon name="Search" />}
        emptyLabel={translate("noResources")}
        onQueryChange={(query) => setSearch({ request, query, resources: request.list(query) })}
        onClose={onClose}
      />
    </WorkbenchPaletteSurface>
  );
};
