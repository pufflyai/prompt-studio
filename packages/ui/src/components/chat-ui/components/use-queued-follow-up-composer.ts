import { type RefObject, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { PromptSelectionSnapshot } from "../../rich-text/prompt-input/plugins/preserve-selection-plugin";
import { createSerializedPromptState, skillOffsets } from "../utils/editor-state";
import type { ChatInputQuestionResponse } from "./chat-input-question-prompt";
import type { ChatInputDraftSource } from "./chat-panel-composer";
import type { QueuedFollowUp } from "./message-types";
import { type QueuedEditIdentity, reconcileQueuedEditIdentities } from "./queued-follow-up-edit-identity";

export interface QueuedFollowUpComposerInput {
  queuedFollowUps: QueuedFollowUp[];
  defaultValue: string;
  draftSource?: ChatInputDraftSource;
  canSubmitDraft?: (text: string) => boolean;
  unsavedEditKeys?: string[];
  onChange?: (text: string) => void;
  onSubmit?: (
    text: string,
    attachments: string[],
    questionResponse?: ChatInputQuestionResponse,
  ) => void | Promise<void>;
  onUpdate?: (itemId: string, prompt: string) => void | Promise<void>;
  onCreate?: (itemId: string, prompt: string) => void | Promise<void>;
  onRestoreDraft?: (itemId: string) => void;
  canRestoreDraft?: boolean;
  disabled?: boolean;
  onSelect?: (item: QueuedFollowUp | null, editKey?: string) => void;
  onDiscard?: (itemId: string) => void;
}

const subscribeToStaticDraft = () => () => {};

const saveDraft = (
  draft: RefObject<{ text: string; state?: string }>,
  source: ChatInputDraftSource | undefined,
  text: string,
  state: string,
) => {
  draft.current = { text, state };
  source?.setSkillOffsets?.(text, skillOffsets(state));
};

const useComposerDraft = (input: QueuedFollowUpComposerInput, editing: boolean) => {
  const { draftSource, defaultValue, canSubmitDraft } = input;
  const subscribe = draftSource?.subscribe ?? subscribeToStaticDraft;
  const read = draftSource?.getSnapshot ?? (() => defaultValue);
  const draft = useRef<{ text: string; state?: string }>({ text: read() });
  // An echo from the live draft already matches Lexical. Only an external replacement, the saved
  // draft preview during a queue edit, or a change in submission eligibility affects the composer.
  const readReplacement = () => {
    const value = read();
    return !editing && draftSource && value === draft.current.text ? null : value;
  };
  const readEligibility = () => canSubmitDraft?.(read()) !== false;
  const replacement = useSyncExternalStore(subscribe, readReplacement, readReplacement);
  const canSubmit = useSyncExternalStore(
    canSubmitDraft ? subscribe : subscribeToStaticDraft,
    readEligibility,
    readEligibility,
  );
  const text = replacement ?? draft.current.text;
  const saved = draft.current.text === text ? draft.current.state : undefined;
  const offsets = !saved && draftSource?.getSkillOffsets?.(text);
  const state = offsets ? createSerializedPromptState(text, offsets) : saved;
  useLayoutEffect(() => {
    if (draft.current.text !== text) draft.current = { text };
  }, [text]);
  return { draft, text, state, canSubmit, replacement };
};

export const useQueuedFollowUpComposer = (input: QueuedFollowUpComposerInput) => {
  const {
    queuedFollowUps,
    draftSource,
    unsavedEditKeys,
    onChange,
    onSubmit,
    onUpdate,
    onCreate,
    onRestoreDraft,
    canRestoreDraft = false,
    disabled = false,
    onSelect,
    onDiscard,
  } = input;
  const [editing, setEditing] = useState<QueuedEditIdentity | null>(null);
  const [retainedEdits, setRetainedEdits] = useState<Record<string, QueuedEditIdentity & { detached: boolean }>>({});
  const [identities, setIdentities] = useState(() => reconcileQueuedEditIdentities(queuedFollowUps, []));
  if (
    identities.length !== queuedFollowUps.length ||
    identities.some((entry, index) => entry.item !== queuedFollowUps[index])
  ) {
    setIdentities(reconcileQueuedEditIdentities(queuedFollowUps, identities));
  }
  const edits = useRef<Record<string, { text: string; state: string }>>({});
  const [, refreshDirtyItems] = useReducer((version: number) => version + 1, 0);
  const {
    draft,
    text: defaultValue,
    state: savedDraftState,
    canSubmit,
    replacement,
  } = useComposerDraft(input, Boolean(editing));
  const [focusSignal, setFocusSignal] = useState(0);
  const selections = useRef<Record<string, PromptSelectionSnapshot>>({});
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [recoveredEdit, setRecoveredEdit] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const editingItem = editing?.item;
  const editKey = editing?.key;
  const savedItem = editKey ? identities.find((entry) => entry.key === editKey)?.item : undefined;
  const createNew = Boolean(editingItem && !savedItem);
  const stale = Boolean(
    editingItem && savedItem && editingItem.revision && editingItem.revision !== savedItem.revision,
  );
  const inputValue = editingItem && editKey ? (edits.current[editKey]?.text ?? editingItem.prompt) : defaultValue;
  const editorState = editKey ? edits.current[editKey]?.state : savedDraftState;
  const select = (entry: QueuedEditIdentity | null, retainCurrent = true) => {
    if (retainCurrent && editing && entry?.key !== editing.key) {
      // Files can finish uploading after the user switches to another queue item.
      setRetainedEdits((current) => ({
        ...current,
        [editing.key]: { ...editing, detached: createNew || Boolean(current[editing.key]?.detached) },
      }));
    }
    setEditing(entry);
    setError(null);
    setNotice(null);
    onSelect?.(entry?.item ?? null, entry?.key);
    setFocusSignal((signal) => signal + 1);
  };
  useEffect(() => {
    if (!editingItem || !editKey || savedItem || updating || disabled || recoveredEdit === editKey) return;
    setRecoveredEdit(editKey);
    if (!canRestoreDraft || !onChange || defaultValue.trim() || queuedFollowUps.length) return;
    // The host moves settings and files before the editor gives the draft its text.
    onRestoreDraft?.(editingItem.id);
    saveDraft(draft, draftSource, inputValue, editorState ?? createSerializedPromptState(inputValue));
    selections.current.draft = selections.current[editKey];
    delete selections.current[editKey];
    onChange(inputValue);
    delete edits.current[editKey];
    setRetainedEdits((current) => {
      const { [editKey]: _restored, ...others } = current;
      return others;
    });
    setEditing(null);
    setError(null);
    onSelect?.(null);
    setFocusSignal((signal) => signal + 1);
    setNotice("This request was sent. Your edit moved to the draft.");
  }, [
    draft,
    draftSource,
    editingItem,
    editKey,
    savedItem,
    updating,
    disabled,
    recoveredEdit,
    canRestoreDraft,
    defaultValue,
    queuedFollowUps.length,
    onRestoreDraft,
    inputValue,
    editorState,
    onChange,
    onSelect,
  ]);
  const saveEdit = (key: string, text: string, state: string) => {
    const previous = edits.current[key];
    edits.current[key] = { text, state };
    // Only the transition into or out of an unsaved edit changes the queue controls.
    if (!savedItem) return;
    const wasDirty = previous !== undefined && previous.text !== savedItem.prompt;
    if (wasDirty !== (text !== savedItem.prompt)) refreshDirtyItems();
  };
  const change = (text: string) => {
    if (!editKey) {
      if (notice && text !== defaultValue) setNotice(null);
      if (draft.current.text !== text) draft.current = { text };
      onChange?.(text);
      return;
    }
    if (edits.current[editKey]?.text !== text) saveEdit(editKey, text, createSerializedPromptState(text));
  };
  const changeState = (text: string, state: string) => {
    if (!editKey) return saveDraft(draft, draftSource, text, state);
    saveEdit(editKey, text, state);
  };
  const clearEdit = (key: string) => {
    setRetainedEdits((current) => {
      const { [key]: _discarded, ...others } = current;
      return others;
    });
    delete edits.current[key];
    delete selections.current[key];
  };
  const discard = () => {
    if (editingItem && editKey) {
      onDiscard?.(editingItem.id);
      clearEdit(editKey);
    }
    select(null, false);
  };
  const submit = async (text: string, attachments: string[], questionResponse?: ChatInputQuestionResponse) => {
    if (questionResponse) return onSubmit?.(text, attachments, questionResponse);
    if (!editingItem || !editKey) return onSubmit?.(text, attachments);
    if (stale || updating) throw new Error("Select the saved request again before updating.");
    setUpdating(true);
    try {
      if (createNew) {
        if (!onCreate) throw new Error("This conversation cannot create a new queue item.");
        await onCreate(editingItem.id, text);
      } else await onUpdate?.(editingItem.id, text);
      clearEdit(editKey);
      select(null, false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update. Your edit is kept.");
      throw failure;
    } finally {
      setUpdating(false);
    }
  };
  const selectionKey = editKey ?? "draft";
  return {
    replaceDraft: Boolean(input.draftSource && !editing && replacement !== null),
    canSubmit,
    initialSelection: selections.current[selectionKey],
    changeSelection: (selection: PromptSelectionSnapshot) => {
      selections.current[selectionKey] = selection;
    },
    draftValue: defaultValue,
    change,
    changeState,
    edit: (item: QueuedFollowUp) => {
      const entry = identities.find((entry) => entry.item.id === item.id && entry.item.revision === item.revision);
      if (!updating && entry) select(entry);
    },
    selectDraft: () => {
      if (!updating) select(null);
    },
    discard,
    editingItem: editingItem ?? null,
    editingItemId: savedItem?.id ?? null,
    itemKeys: new Map(identities.map(({ item, key }) => [item.id, key])),
    retainedEdits: Object.values(retainedEdits)
      .filter(
        ({ key, detached }) =>
          key !== editKey &&
          (detached || edits.current[key] || unsavedEditKeys?.includes(key)) &&
          !identities.some((entry) => entry.key === key),
      )
      .map(({ key, item }) => ({ key, text: edits.current[key]?.text ?? item.prompt })),
    resumeEdit: (key: string) => {
      const entry = retainedEdits[key];
      if (!updating && entry) select(entry);
    },
    editorKey: selectionKey,
    focusSignal,
    inputValue,
    editorState,
    isEditing: Boolean(editingItem),
    submit,
    error,
    notice:
      notice ??
      (createNew ? "This edit no longer matches a saved queue item. Create a new queue item to keep it." : null),
    createNew,
    updating,
    stale,
    dirtyItemIds: identities
      .filter(({ item, key }) => {
        const edit = edits.current[key];
        return (edit && edit.text !== item.prompt) || unsavedEditKeys?.includes(key);
      })
      .map(({ item }) => item.id),
  };
};
