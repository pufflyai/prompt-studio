import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { Check, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { useLegacyDialogEscape } from "@/utils/legacy-dialog-escape";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";

interface InlineEditActionsProps {
  cancelLabel: string;
  saveLabel: string;
  onCancel: () => void;
  onSave: () => void;
}

const InlineEditActions = (props: InlineEditActionsProps) => {
  const { cancelLabel, saveLabel, onCancel, onSave } = props;

  return (
    <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-xs)", flexShrink: "0" }}>
      <Button
        type="button"
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        aria-label={saveLabel}
        onClick={onSave}
      >
        <Check size={14} aria-hidden />
      </Button>
      <Button
        type="button"
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        aria-label={cancelLabel}
        onClick={onCancel}
      >
        <X size={14} aria-hidden />
      </Button>
    </div>
  );
};

interface EditModeTextSurfaceProps {
  accessibleName: string;
  header?: boolean;
  value: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
}

const EditModeTextSurface = (props: EditModeTextSurfaceProps) => {
  const { accessibleName, header, value, onCancel, onChange, onSave } = props;
  const elementRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    elementRef.current?.focus();
    elementRef.current?.select();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onSave();
    }
    if (event.key === "Escape") onCancel();
  };

  return (
    <input
      ref={elementRef}
      type="text"
      aria-label={accessibleName}
      defaultValue={value}
      className="pstdio-edit-table-text-editor"
      data-header={header || undefined}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={handleKeyDown}
    />
  );
};

interface EditModeHeaderEditorProps {
  accessibleName: string;
  draft: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
}

export const EditModeHeaderEditor = (props: EditModeHeaderEditorProps) => {
  const { accessibleName, draft, onCancel, onChange, onSave } = props;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "calc(var(--ui-spacing) * 10)",
        background: "var(--pstdio-surface-subtle)",
        zIndex: "1",
      }}
    >
      <EditModeTextSurface
        accessibleName={`Rename column ${accessibleName}`}
        header
        value={draft}
        onChange={onChange}
        onSave={onSave}
        onCancel={onCancel}
      />
      <div
        style={{
          position: "absolute",
          top: "50%",
          right: "var(--pstdio-space-xs)",
          transform: "translateY(-50%)",
          background: "var(--pstdio-surface-subtle)",
        }}
      >
        <InlineEditActions
          saveLabel="Save column name"
          cancelLabel="Cancel column rename"
          onSave={onSave}
          onCancel={onCancel}
        />
      </div>
    </div>
  );
};

interface EditModeCellEditorProps {
  anchorRef: RefObject<HTMLElement | null>;
  customEditor?: ReactNode;
  draft: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
}

export const EditModeCellEditor = (props: EditModeCellEditorProps) => {
  const { anchorRef, customEditor, draft, onCancel, onChange, onSave } = props;

  const container = useUiPortalContainer();
  const scope = useScopedOpen({ open: true });
  const contentRef = useRef<HTMLDivElement>(null);
  useLegacyDialogEscape(Boolean(scope.open), (event) => {
    if (!contentRef.current?.checkVisibility({ visibilityProperty: true })) return false;
    event.preventDefault();
    onCancel();
    return true;
  });

  return (
    <Popover
      container={container}
      open={scope.open}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === "escape-key") onCancel();
        else details.cancel();
      }}
    >
      <PopoverContent
        ref={contentRef}
        anchor={anchorRef.current ?? undefined}
        aria-label="Cell editor"
        align="start"
        sideOffset={-40}
        initialFocus="none"
        data-table-cell-editor
      >
        <ScrollArea
          data-table-cell-editor-body
          contentProps={{ style: { minHeight: "2.5rem" } }}
          viewportProps={{ style: { maxHeight: "12rem", overscrollBehavior: "contain" } }}
          style={{ width: "100%", minHeight: "2.5rem", maxHeight: "12rem" }}
        >
          {customEditor ?? (
            <EditModeTextSurface
              accessibleName="Edit cell"
              value={draft}
              onChange={onChange}
              onSave={onSave}
              onCancel={onCancel}
            />
          )}
        </ScrollArea>
        <div className="pstdio-row" data-table-cell-editor-footer>
          <InlineEditActions saveLabel="Save cell" cancelLabel="Cancel cell edit" onSave={onSave} onCancel={onCancel} />
        </div>
      </PopoverContent>
    </Popover>
  );
};
