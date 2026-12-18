import type { PaletteEntry } from "@pstdio/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { resourcePickerLimit, type WorkbenchCore } from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import { externalLinkIcon } from "../shared/icon";
import { useLiveResourceRefresh } from "../shared/use-live-resource-refresh";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { SEARCH_MODE_ID } from "./palette-view";
import { WorkbenchResourcePaletteIcon } from "./resource-palette";

const RESOURCE_QUERY_DEBOUNCE_MS = 150;

interface UseWorkbenchCommandPaletteResourceEntriesInput {
  workbench: WorkbenchCore;
  query: string;
  open: boolean;
  onClose: () => void;
}

// Fetches extension-provided palette results for the live query (debounced) and maps
// them to search-mode palette entries. Provider errors are isolated by the registry, so
// one failing provider never blanks the palette.
export const useWorkbenchCommandPaletteResourceEntries = (input: UseWorkbenchCommandPaletteResourceEntriesInput) => {
  const { workbench, query, open, onClose } = input;
  const refreshToken = useWorkbenchStore(workbench.commandPaletteResources.store, (state) => state.refreshToken);
  const [entries, setEntries] = useState<(PaletteEntry & { assetType: string })[]>([]);
  const [live, setLive] = useState(false);
  const [revision, setRevision] = useState(0);
  useLiveResourceRefresh(open && live, () => setRevision((value) => value + 1));
  const liveScope = useRef({});
  const closeRef = useRef(onClose);

  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      liveScope.current = {};
      setEntries([]);
      setLive(false);
      return;
    }

    // Read so an explicit registry refresh (refreshToken bump) re-runs this query.
    void refreshToken;
    void revision;
    setLive(false);
    const controller = new AbortController();
    const handle = setTimeout(() => {
      void workbench.commandPaletteResources
        .queryProviders({ query, limit: resourcePickerLimit, signal: controller.signal, liveScope: liveScope.current })
        .then((groups) => {
          if (controller.signal.aborted) return;
          setLive(groups.some((group) => group.results.some((result) => result.target && result.indicator)));
          setEntries(
            groups.flatMap((group) =>
              group.results.map((result) => ({
                id: `workbench-command-palette-resource:${result.id}`,
                mode: SEARCH_MODE_ID,
                assetType:
                  workbench.commandPaletteResources.store.getState().providers[group.providerId]?.resourceKind ??
                  group.providerId,
                label: result.label,
                searchText: `${query} ${result.label} ${(result.keywords ?? []).join(" ")}`.trim(),
                endContent: externalLinkIcon(result.target),
                group: result.group ?? group.title,
                icon: (
                  <WorkbenchResourcePaletteIcon
                    icon={result.resource?.icon ?? result.icon}
                    iconColor={result.resource?.iconColor}
                    iconLabel={result.resource?.iconLabel}
                    indicator={result.indicator}
                  />
                ),
                onActivate: () => {
                  void runUserAction(workbench, result.label, () => result.activate(), {
                    inlineTarget: "command-palette",
                    onSuccess: closeRef.current,
                  });
                },
              })),
            ),
          );
        });
    }, RESOURCE_QUERY_DEBOUNCE_MS);

    return () => {
      controller.abort();
      clearTimeout(handle);
    };
  }, [workbench, query, open, refreshToken, revision]);

  return entries;
};
