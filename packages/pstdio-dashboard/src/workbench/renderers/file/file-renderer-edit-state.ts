import { workbenchText } from "@/workbench/model/shared/localization";
// Owns the editable file renderer's save lifecycle: the last loaded or saved
// value (the baseline), the local draft, the one in-flight save, and
// refresh events that arrive while a draft or save exists.
//
// Invariants (from the renderer edit/refresh lifecycle PRD):
// - a change equal to the baseline never schedules a save
// - at most one save runs at a time; the baseline advances when it succeeds
// - a failed save keeps the draft so a later change or flush retries it
// - refresh events are deferred while a draft or save exists and coalesce
//   into one reload after the last save settles

import type {
  FileRendererRefreshEnvelope,
  FileRendererRefreshOrigin,
  FileRendererSaveResult,
} from "../../model/registries/renderers/file-renderer-registry";
import { UnconfirmedFileSaveError } from "./file-renderer-save-operation";
import { acquireFileSaveTurn } from "./file-renderer-save-queue";

export interface FileEditControllerState {
  dirty: boolean;
  saving: boolean;
  saveError?: string;
  saveUnconfirmed?: true;
  removed?: true;
}

type FileSave = (value: string, origin: FileRendererRefreshOrigin) => Promise<FileRendererSaveResult | undefined>;

export type FileEditControllerInput = {
  binding: Omit<FileRendererRefreshOrigin, "operationId"> & { resourceKey?: string };
  debounceMs: number;
  saveMode?: "auto" | "manual";
  saveKey?: string;
  saveOwner?: object;
  load: (event?: FileRendererRefreshEnvelope) => void;
  createOperationId?: () => string;
  onStateChange?: (state: FileEditControllerState) => void;
} & (
  | { save: FileSave; prepareSave?: never }
  | { prepareSave: (...input: Parameters<FileSave>) => () => ReturnType<FileSave>; save?: never }
);

export type FileEditController = ReturnType<typeof createFileEditController>;

export const createFileEditController = (input: FileEditControllerInput) => {
  let baseline: string | undefined;
  let removed = false;
  let baselineRevision: string | undefined;
  let draft: string | null = null;
  let activeSave: { value: string; origin: FileRendererRefreshOrigin } | null = null;
  let pendingSave: string | null = null;
  let saveTurn: ReturnType<typeof acquireFileSaveTurn> | undefined;
  let saveError: string | undefined;
  let saveUnconfirmed = false;
  let deferredRevision: string | undefined;
  let genericRefreshDeferred = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let operationSequence = 0;
  const seenRefreshRevisions = new Set<string>();
  const completedOperationIds = new Set<string>();

  const describeError = (error: unknown) => (error instanceof Error ? error.message : workbenchText("fileSaveFailed"));
  const getState = (): FileEditControllerState => ({
    dirty: draft !== null || (activeSave !== null && activeSave.value !== baseline),
    saving: activeSave !== null,
    ...(saveError ? { saveError } : {}),
    ...(saveUnconfirmed ? { saveUnconfirmed: true as const } : {}),
    ...(removed ? { removed: true as const } : {}),
  });
  const notify = () => input.onStateChange?.(getState());

  const clearTimer = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  const nextOperationId = () => input.createOperationId?.() ?? `file-save-${Date.now()}-${++operationSequence}`;

  const hasPendingLocalState = () =>
    draft !== null || activeSave !== null || pendingSave !== null || timer !== null || Boolean(saveError);

  const deferRefresh = (event: FileRendererRefreshEnvelope) => {
    if (event.revision && (!deferredRevision || event.revision.localeCompare(deferredRevision) > 0)) {
      deferredRevision = event.revision;
    }
    if (!event.revision) genericRefreshDeferred = true;
  };

  const isSelfRefresh = (event: FileRendererRefreshEnvelope) => {
    const operationId = event.origin?.operationId;
    if (!operationId) return false;
    if (event.origin?.rendererId !== input.binding.rendererId) return false;
    if (event.origin.instanceId !== input.binding.instanceId) return false;
    return activeSave?.origin.operationId === operationId || completedOperationIds.has(operationId);
  };

  const takeDeferredRefresh = (savedRevision?: string) => {
    if (draft !== null || activeSave || pendingSave !== null) return;
    const revision = deferredRevision;
    const generic = genericRefreshDeferred;
    deferredRevision = undefined;
    genericRefreshDeferred = false;
    if (revision && (!savedRevision || revision.localeCompare(savedRevision) > 0)) {
      input.load({ resourceKey: input.binding.resourceKey, revision });
      return;
    }
    if (generic) input.load({ resourceKey: input.binding.resourceKey });
  };

  const acceptSave = (value: string, revision?: string) => {
    baseline = value;
    baselineRevision = revision ?? baselineRevision;
    if (draft === baseline) {
      draft = null;
      clearTimer();
    }
    notify();
    if (draft !== null) schedule();
    else takeDeferredRefresh(revision);
  };

  const runSave = (value = draft) => {
    if (removed || value === null || activeSave || saveError || saveUnconfirmed) return;
    const shown = draft ?? baseline;
    draft = shown === value ? null : (shown ?? null);
    const origin = {
      rendererId: input.binding.rendererId,
      instanceId: input.binding.instanceId,
      operationId: nextOperationId(),
    };
    activeSave = { value, origin };
    notify();
    if (input.saveKey) saveTurn ??= acquireFileSaveTurn(input.saveKey, input.saveOwner);
    const save = input.prepareSave?.(value, origin) ?? (() => input.save!(value, origin));
    const saving = saveTurn?.ready ? saveTurn.ready.then(save) : Promise.resolve(save());
    void saving
      .then((result) => {
        if (activeSave?.origin.operationId !== origin.operationId) return;
        activeSave = null;
        completedOperationIds.add(origin.operationId);
        if (completedOperationIds.size > 20) completedOperationIds.delete(completedOperationIds.values().next().value!);
        acceptSave(value, result?.revision);
      })
      .catch((error) => {
        if (removed) return;
        if (activeSave?.origin.operationId !== origin.operationId) return;
        activeSave = null;
        if (draft === null) draft = value;
        saveError = describeError(error);
        saveUnconfirmed = error instanceof UnconfirmedFileSaveError;
        notify();
      })
      .finally(() => {
        const requested = pendingSave;
        pendingSave = null;
        if (requested !== null && !removed && !saveUnconfirmed) {
          saveError = undefined;
          runSave(requested);
          return;
        }
        saveTurn?.release();
        saveTurn = undefined;
      });
  };

  const schedule = () => {
    clearTimer();
    if (input.saveMode === "manual") return;
    timer = setTimeout(() => {
      timer = null;
      runSave();
    }, input.debounceMs);
  };

  return {
    getDraft() {
      return draft ?? activeSave?.value ?? baseline;
    },
    markRemoved() {
      const retain = hasPendingLocalState();
      removed = true;
      draft = draft ?? activeSave?.value ?? null;
      activeSave = null;
      clearTimer();
      notify();
      return retain;
    },
    getBaseline: () => baseline,
    getState,
    setBaseline(value: string | undefined, revision?: string) {
      baseline = value;
      baselineRevision = revision;
      notify();
    },
    // Takes a freshly loaded value as the new baseline and returns the value the
    // editor was showing, so the caller can tell whether the editor must show
    // something else. Returns null while pending local state must keep the
    // editor: the refresh is deferred until the save settles.
    acceptLoaded(value: string | undefined, revision?: string) {
      if (removed) return null;
      if (hasPendingLocalState()) {
        deferRefresh(revision ? { revision } : {});
        return null;
      }
      const shown = baseline;
      baseline = value;
      baselineRevision = revision;
      notify();
      return { shown };
    },
    handleChange(value: string) {
      if (removed) {
        draft = value;
        notify();
        return;
      }
      if (saveError && value === draft) return;
      if (!saveUnconfirmed) saveError = undefined;
      if (value === baseline && !activeSave) {
        draft = null;
        clearTimer();
        notify();
        return;
      }
      if (activeSave?.value === value) {
        draft = null;
        clearTimer();
        notify();
        return;
      }
      draft = value;
      schedule();
      notify();
    },
    handleRefreshEvent(event: FileRendererRefreshEnvelope = {}) {
      if (removed) return;
      if (event.resourceKey && event.resourceKey !== input.binding.resourceKey) return;
      if (isSelfRefresh(event)) return;
      if (event.revision && seenRefreshRevisions.has(event.revision)) return;
      if (event.revision) seenRefreshRevisions.add(event.revision);
      if (hasPendingLocalState()) {
        deferRefresh(event);
        return;
      }
      if (event.revision && baselineRevision && event.revision.localeCompare(baselineRevision) <= 0) return;
      input.load(event);
    },
    confirmSave(value: string, revision?: string) {
      if (!saveUnconfirmed || removed) return;
      saveError = undefined;
      saveUnconfirmed = false;
      acceptSave(value, revision);
    },
    retry() {
      if (!saveError || saveUnconfirmed || draft === null || activeSave) return;
      saveError = undefined;
      notify();
      runSave();
    },
    retryLoad() {
      if (removed) return;
      input.load({ resourceKey: input.binding.resourceKey });
    },
    flush() {
      clearTimer();
      if (input.saveMode === "manual" && !saveUnconfirmed) saveError = undefined;
      if (activeSave) {
        pendingSave = draft;
        return;
      }
      runSave();
    },
  };
};
