import { Spinner, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { AlertMessage } from "@/components/primitives/alert";
import { TagEditor } from "./tag-editor";
import type { TagEditorProps, TagEditorValue } from "./tag-editor.types";
import { TagEditorSaveBar } from "./tag-editor-save-bar";

export interface SaveTagSettingsInput<TValue> {
  deletedIds: Set<string>;
  drafts: TagEditorValue[];
  values: TValue[];
}

type EditorLabels = Pick<
  TagEditorProps,
  | "actionOptions"
  | "actionsLabel"
  | "addLabel"
  | "addName"
  | "colorOptions"
  | "deleteButtonText"
  | "deleteHeadline"
  | "defaultValueLabel"
  | "deleteNotificationText"
  | "description"
  | "framed"
  | "iconOptions"
  | "readOnly"
  | "showDefault"
  | "onSetDefault"
  | "showColumnHeaders"
  | "showIcons"
  | "title"
  | "valueColumnLabel"
>;

type SortableValue = { id: string; sortOrder: number };

export interface TagSettingsPanelProps<TValue extends SortableValue> extends EditorLabels {
  errorTitle: string;
  loadingText?: string;
  resetLabel?: string;
  saveLabel?: string;
  /** Loaded values; pass undefined while the initial load is pending. */
  values: TValue[] | undefined;
  /** Load/save error surfaced by the host's data layer. */
  loadError?: unknown;
  /**
   * Persists the pending edits. The host owns fetching and cache invalidation;
   * the panel resets its delete tracking once the returned promise resolves.
   */
  onSave: (input: SaveTagSettingsInput<TValue>) => Promise<void>;
  toEditorValue: (value: TValue) => TagEditorValue;
  valueNeedsUpdate: (original: TValue, draft: TagEditorValue) => boolean;
}

const bySortOrder = (left: TagEditorValue, right: TagEditorValue) =>
  left.sortOrder - right.sortOrder || left.name.localeCompare(right.name);

const toEditorValues = <TValue extends SortableValue>(
  values: TValue[],
  toEditorValue: (value: TValue) => TagEditorValue,
) => values.map(toEditorValue).sort(bySortOrder);

const findOriginalValue = <TValue extends SortableValue>(values: TValue[], draft: TagEditorValue) =>
  values.find((value) => value.id === draft.id);

const hasTagValueChanges = <TValue extends SortableValue>(
  values: TValue[],
  drafts: TagEditorValue[],
  deletedIds: Set<string>,
  valueNeedsUpdate: (original: TValue, draft: TagEditorValue) => boolean,
) => {
  if (deletedIds.size > 0) return true;

  return drafts.some((draft) => {
    if (draft.isNew) return true;
    const original = findOriginalValue(values, draft);
    if (!original) return true;
    return valueNeedsUpdate(original, draft) || draft.sortOrder !== original.sortOrder;
  });
};

const errorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  return error ? String(error) : null;
};

export const TagSettingsPanel = <TValue extends SortableValue>(props: TagSettingsPanelProps<TValue>) => {
  const {
    errorTitle,
    loadingText = "Loading...",
    resetLabel,
    saveLabel,
    values: loadedValues,
    loadError,
    onSave,
    readOnly,
    toEditorValue,
    valueNeedsUpdate,
    ...editorProps
  } = props;
  const [drafts, setDrafts] = useState<TagEditorValue[]>([]);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const values = loadedValues ?? [];

  // Edits never refetch in the background, so loaded values only change on
  // initial load and after a save invalidates the host's cache — keeping local
  // drafts in sync.
  useEffect(() => {
    if (loadedValues) setDrafts(toEditorValues(loadedValues, toEditorValue));
  }, [loadedValues, toEditorValue]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSave({ deletedIds, drafts, values });
      setDeletedIds(new Set());
    } catch (error) {
      setSaveError(error);
    } finally {
      setIsSaving(false);
    }
  };

  const hasChanges = hasTagValueChanges(values, drafts, deletedIds, valueNeedsUpdate);
  const error = errorMessage(loadError) ?? errorMessage(saveError);

  const handleDeleteValue = (value: TagEditorValue) => {
    if (!value.isNew) setDeletedIds(new Set([...deletedIds, value.id]));
    setDrafts(drafts.filter((draft) => draft.id !== value.id));
  };

  const handleReset = () => {
    setDrafts(toEditorValues(values, toEditorValue));
    setDeletedIds(new Set());
    setSaveError(null);
  };

  return (
    <div
      className="pstdio-stack"
      style={{
        boxSizing: "border-box",
        minHeight: "100%",
        padding: "var(--pstdio-space-2xl)",
        gap: "var(--pstdio-space-2xl)",
        backgroundColor: "var(--ui-background)",
        color: "var(--ui-foreground)",
      }}
    >
      {error ? (
        <AlertMessage status="error" colorPalette="red" title={errorTitle} size="sm">
          {error}
        </AlertMessage>
      ) : null}
      {loadedValues === undefined ? (
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", color: "var(--ui-muted-foreground)" }}>
          <Spinner size="sm" />
          <Text textStyle="paragraph/S/regular">{loadingText}</Text>
        </div>
      ) : (
        <TagEditor
          {...editorProps}
          readOnly={readOnly}
          values={drafts}
          onValuesChange={setDrafts}
          onDeleteValue={handleDeleteValue}
          onSetDefault={
            editorProps.showDefault
              ? (value) => setDrafts(drafts.map((draft) => ({ ...draft, isDefault: draft.id === value.id })))
              : editorProps.onSetDefault
          }
          hasChanges={hasChanges}
          isSaving={isSaving}
          headerActions={
            readOnly ? undefined : (
              <TagEditorSaveBar
                hasChanges={hasChanges}
                isSaving={isSaving}
                resetLabel={resetLabel}
                saveLabel={saveLabel}
                onSave={() => void handleSave()}
                onReset={handleReset}
              />
            )
          }
        />
      )}
    </div>
  );
};
