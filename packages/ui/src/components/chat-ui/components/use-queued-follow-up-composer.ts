import { useEffect, useState } from "react";
import type { PromptSelectionSnapshot } from "../../rich-text/prompt-input/plugins/preserve-selection-plugin";
import { createSerializedPromptState } from "../utils/editor-state";
import type { ChatInputQuestionResponse } from "./chat-input-question-prompt";
import type { QueuedFollowUp } from "./message-types";
import { type QueuedEditIdentity, reconcileQueuedEditIdentities } from "./queued-follow-up-edit-identity";

export interface QueuedFollowUpComposerInput {
  queuedFollowUps: QueuedFollowUp[];
  defaultValue: string;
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

export const useQueuedFollowUpComposer = (input: QueuedFollowUpComposerInput) => {
  const {
    queuedFollowUps,
    defaultValue,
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
  const [edits, setEdits] = useState<Record<string, { text: string; state: string }>>({});
  const [draftState, setDraftState] = useState<{ text: string; state: string } | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [selections, setSelections] = useState<Record<string, PromptSelectionSnapshot>>({});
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
  const inputValue = editingItem && editKey ? (edits[editKey]?.text ?? editingItem.prompt) : defaultValue;
  const savedDraftState = draftState?.text === defaultValue ? draftState.state : undefined;
  const editorState = editKey ? edits[editKey]?.state : savedDraftState;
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
    setDraftState({ text: inputValue, state: editorState ?? createSerializedPromptState(inputValue) });
    setSelections((current) => {
      const { [editKey]: selection, ...others } = current;
      return { ...others, draft: selection };
    });
    onChange(inputValue);
    setEdits((current) => {
      const next = { ...current };
      delete next[editKey];
      return next;
    });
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
  const change = (text: string) => {
    if (!editKey) {
      if (text !== defaultValue) setNotice(null);
      onChange?.(text);
      return;
    }
    setEdits((current) => ({ ...current, [editKey]: { text, state: createSerializedPromptState(text) } }));
  };
  const changeState = (text: string, state: string) => {
    if (!editKey) {
      setDraftState({ text, state });
      return;
    }
    setEdits((current) => ({ ...current, [editKey]: { text, state } }));
  };
  const clearEdit = (key: string) => {
    setRetainedEdits((current) => {
      const { [key]: _discarded, ...others } = current;
      return others;
    });
    setEdits((current) => {
      const { [key]: _discarded, ...others } = current;
      return others;
    });
    setSelections((current) => {
      const { [key]: _discarded, ...others } = current;
      return others;
    });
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
    initialSelection: selections[selectionKey],
    changeSelection: (selection: PromptSelectionSnapshot) =>
      setSelections((current) => ({ ...current, [selectionKey]: selection })),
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
          (detached || edits[key] || unsavedEditKeys?.includes(key)) &&
          !identities.some((entry) => entry.key === key),
      )
      .map(({ key, item }) => ({ key, text: edits[key]?.text ?? item.prompt })),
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
        const edit = edits[key];
        return (edit && edit.text !== item.prompt) || unsavedEditKeys?.includes(key);
      })
      .map(({ item }) => item.id),
  };
};
