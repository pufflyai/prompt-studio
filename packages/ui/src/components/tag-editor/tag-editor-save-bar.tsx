import { Button } from "@ui-sdk/react/button";

export interface TagEditorSaveBarProps {
  onSave: () => void;
  onReset: () => void;
  hasChanges?: boolean;
  isSaving?: boolean;
  resetLabel?: string;
  saveLabel?: string;
}

/**
 * The single commit point for a tag settings screen, anchored in its header.
 * Reset only appears while edits are pending, so the resting state stays quiet.
 */
export const TagEditorSaveBar = (props: TagEditorSaveBarProps) => {
  const { onSave, onReset, hasChanges, isSaving, resetLabel = "Reset", saveLabel = "Save" } = props;

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
      {hasChanges ? (
        <Button data-size="sm" data-variant="ghost" onClick={onReset} disabled={isSaving}>
          {resetLabel}
        </Button>
      ) : null}
      <Button
        data-size="sm"
        data-variant="solid"
        onClick={onSave}
        aria-busy={isSaving || undefined}
        disabled={!hasChanges || isSaving}
      >
        {saveLabel}
      </Button>
    </div>
  );
};
