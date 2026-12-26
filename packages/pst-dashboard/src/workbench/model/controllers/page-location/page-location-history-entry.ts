import type { PageLocation } from "@pstdio/sdk/extensions";
import { serializeWorkbenchPageUrl } from "pst-api-contracts";
import type { WorkbenchPageContribution, WorkbenchPageResourceCodec } from "../../registries/pages/page-registry";
import { createWorkbenchStore } from "../../shared/store/workbench-store";
import { workbenchPageLocationRouteKey } from "./page-location-normalization";
import type {
  CreateWorkbenchPageLocationControllerInput,
  WorkbenchPageHistoryState,
  WorkbenchPageLocationDiagnostic,
  WorkbenchPageLocationHistoryState,
} from "./page-location-types";

export const createPageHistoryEntry =
  (input: {
    pages(): WorkbenchPageContribution[];
    resources: WorkbenchPageResourceCodec;
    removalVersion?(): number;
    removalEpoch?(): string;
  }) =>
  (
    projectId: string,
    location: PageLocation | undefined,
    index: number,
    context: Pick<WorkbenchPageHistoryState, "modeId" | "modeVisits" | "unrestored"> = {},
  ) => ({
    url: location
      ? serializeWorkbenchPageUrl({ projectId, location, pages: input.pages(), resources: input.resources })
      : `/projects/${encodeURIComponent(projectId)}`,
    state: {
      kind: "pstdio.page-location",
      index,
      projectId,
      ...(!location && context.modeId ? { modeId: context.modeId } : {}),
      ...(context.modeVisits?.length ? { modeVisits: context.modeVisits } : {}),
      ...(context.unrestored ? { unrestored: true } : {}),
      ...(location
        ? { routeKey: workbenchPageLocationRouteKey(location, input.resources, input.pages()), location }
        : {}),
      removalVersion: input.removalVersion?.() ?? 0,
      removalEpoch: input.removalEpoch?.(),
    } satisfies WorkbenchPageHistoryState,
  });

type HistoryRemovalSource = Pick<
  CreateWorkbenchPageLocationControllerInput<never>,
  "getResourceRemovalEpoch" | "restoreHistoryLocation"
>;

/** Resources removed after this version no longer exist for the entry. */
export const historyRemovalVersion = (input: HistoryRemovalSource) => (state: WorkbenchPageHistoryState) =>
  state.removalEpoch === input.getResourceRemovalEpoch?.() ? (state.removalVersion ?? 0) : 0;

export const restoredModeVisits = (input: HistoryRemovalSource, state: WorkbenchPageHistoryState) => {
  const version = historyRemovalVersion(input)(state);
  return (state.modeVisits ?? []).map((visit) => ({
    ...visit,
    location: visit.location && (input.restoreHistoryLocation?.(visit.location, version) ?? visit.location),
  }));
};

export const createPageLocationFailureHandler =
  (report?: (diagnostic: WorkbenchPageLocationDiagnostic) => void) =>
  (source: WorkbenchPageLocationDiagnostic["source"], error: unknown) => {
    const diagnostic: WorkbenchPageLocationDiagnostic = {
      code: "page-location-unresolved",
      source,
      message: error instanceof Error ? error.message : String(error),
    };
    report?.(diagnostic);
    return { ok: false, diagnostic } as const;
  };

/** An app can start the history, for example from its URL. Back then leads out of the app. */
export const createPageLocationHistory = (inAppMode: () => boolean) => {
  let index = 0;
  let maxIndex = 0;
  const store = createWorkbenchStore<WorkbenchPageLocationHistoryState>({
    name: "workbench.page-location-history",
    initialState: { canGoBack: false, canGoForward: false },
  });
  const canGoBack = () => index > 0;
  const canGoForward = () => index < maxIndex;
  const publish = () =>
    store.setState(
      { canGoBack: canGoBack() || inAppMode(), canGoForward: canGoForward() },
      false,
      "pageLocationHistory",
    );
  return {
    store,
    publish,
    canGoBack,
    canGoForward,
    getIndex: () => index,
    commitIndex(next: number, push: boolean) {
      index = next;
      if (push) maxIndex = next;
    },
    adopt(next: number) {
      index = next;
      maxIndex = Math.max(maxIndex, next);
      publish();
    },
    reset() {
      index = 0;
      maxIndex = 0;
      publish();
    },
  };
};
