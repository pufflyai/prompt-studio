import { chakra, IconButton } from "@chakra-ui/react";
import { Check, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { ScopedPopover as Popover } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";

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
      <IconButton type="button" size="2xs" variant="ghost" aria-label={saveLabel} onClick={onSave}>
        <Check />
      </IconButton>
      <IconButton type="button" size="2xs" variant="ghost" aria-label={cancelLabel} onClick={onCancel}>
        <X />
      </IconButton>
    </div>
  );
};

interface EditModeTextSurfaceProps {
  accessibleName: string;
  textStyle: string;
  value: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
}

const EditModeTextSurface = (props: EditModeTextSurfaceProps) => {
  const { accessibleName, textStyle, value, onCancel, onChange, onSave } = props;
  const elementRef = useRef<HTMLDivElement>(null);
  const initialValueRef = useRef(value);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    element.textContent = initialValueRef.current;
    element.focus();
    const selection = globalThis.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onSave();
    }
    if (event.key === "Escape") onCancel();
  };

  return (
    <chakra.div
      ref={elementRef}
      role="textbox"
      aria-label={accessibleName}
      contentEditable
      suppressContentEditableWarning
      height="10"
      width="100%"
      paddingX="xs"
      paddingY="xs"
      overflow="hidden"
      background="transparent"
      border="none"
      borderRadius="0"
      outline="none"
      textStyle={textStyle}
      textOverflow="ellipsis"
      whiteSpace="nowrap"
      onInput={(event) => onChange(event.currentTarget.textContent ?? "")}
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
        textStyle="label/S/medium"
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

  return (
    <Popover.Root
      open
      closeOnInteractOutside={false}
      positioning={{
        placement: "bottom-start",
        offset: { mainAxis: -40 },
        getAnchorElement: () => anchorRef.current,
      }}
    >
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            data-table-cell-editor
            width="calc(var(--reference-width) + 3rem)"
            minWidth="calc(var(--reference-width) + 3rem)"
            maxWidth="calc(100vw - 2rem)"
            padding="0"
            overflow="hidden"
            background="bg"
            animation="none"
            zIndex="popover"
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
                  textStyle="paragraph/S/regular"
                  value={draft}
                  onChange={onChange}
                  onSave={onSave}
                  onCancel={onCancel}
                />
              )}
            </ScrollArea>
            <div
              className="pstdio-flex"
              data-table-cell-editor-footer
              style={{
                height: "calc(var(--ui-spacing) * 8)",
                flexShrink: "0",
                alignItems: "center",
                justifyContent: "flex-end",
                paddingInline: "var(--pstdio-space-md)",
                borderTopWidth: "1px",
                borderTopStyle: "solid",
                borderColor: "var(--pstdio-border-subtle)",
                background: "var(--pstdio-surface-subtle)",
              }}
            >
              <InlineEditActions
                saveLabel="Save cell"
                cancelLabel="Cancel cell edit"
                onSave={onSave}
                onCancel={onCancel}
              />
            </div>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
