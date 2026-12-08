import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, GripVertical, Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { IconButton } from "./icon-button";
import { TagEditorName, TagEditorRow } from "./tag-editor-row";
import type { TagEditorProps, TagEditorValue } from "./tag-editor-types";

export type {
  TagEditorAction,
  TagEditorColor,
  TagEditorIcon,
  TagEditorProps,
  TagEditorValue,
} from "./tag-editor-types";

export const TagEditor = ({
  title,
  onTitleChange,
  values,
  onValuesChange,
  colors,
  icons,
  actions,
  actionsLabel = "Actions",
  defaultValue,
  addLabel = "Add option",
  addName = "New option",
  readOnly,
  headerActions,
}: TagEditorProps) => {
  const [editing, setEditing] = useState<{ id: string } | "title">();
  const [deleting, setDeleting] = useState<TagEditorValue>();
  const [dragged, setDragged] = useState<string>();
  const [target, setTarget] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const heading = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const draggedIndex = values.findIndex(({ id }) => id === dragged);
  const preferred = values.find(({ id }) => id === defaultValue?.id);

  const update = (id: string, patch: Partial<TagEditorValue>) => {
    if (!readOnly) onValuesChange(values.map((value) => (value.id === id ? { ...value, ...patch } : value)));
  };

  const reorder = (source: string, destination: number) => {
    const current = values.findIndex(({ id }) => id === source);
    if (readOnly || current < 0 || current === destination || destination < 0 || destination >= values.length) return;
    const updated = [...values];
    const [option] = updated.splice(current, 1);
    updated.splice(destination, 0, option);
    onValuesChange(updated);
    setAnnouncement(`${option.name} moved to position ${destination + 1} of ${values.length}.`);
  };

  const finishDrag = () => {
    setDragged(undefined);
    setTarget(undefined);
  };

  const confirmDelete = () => {
    if (!deleting || readOnly || deleting.id === defaultValue?.id) return;
    onValuesChange(values.filter(({ id }) => id !== deleting.id));
    setAnnouncement(`${deleting.name} deleted.`);
    setDeleting(undefined);
    requestAnimationFrame(() => addButton.current?.focus());
  };

  return (
    <section aria-labelledby={heading} className="pstdio-tag-editor">
      <header className="pstdio-tag-header">
        <h2 id={heading} aria-label={title} className="pstdio-tag-heading">
          {onTitleChange && !readOnly ? (
            <TagEditorName
              name={title}
              label="Rename tag group"
              editing={editing === "title"}
              onStart={() => setEditing("title")}
              onFinish={(name) => {
                if (name && name !== title) onTitleChange(name);
                setEditing(undefined);
              }}
            />
          ) : (
            title
          )}
        </h2>
        {headerActions}
      </header>
      <div className="pstdio-tag-panel" data-has-actions={actions ? "" : undefined}>
        <div className="pstdio-tag-columns">
          <span>Name</span>
          {actions && <span>{actionsLabel}</span>}
        </div>
        <ul aria-label="Tag options">
          {values.map((value, index) => {
            const dropSide = draggedIndex < index ? "after" : "before";
            return (
              <li
                key={value.id}
                className="pstdio-tag-row"
                data-dragged={dragged === value.id || undefined}
                data-drop-side={target === value.id && dragged ? dropSide : undefined}
                onDragOver={(event) => {
                  if (!dragged || dragged === value.id || readOnly) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setTarget(value.id);
                }}
                onDragLeave={(event) => {
                  if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                  setTarget((current) => (current === value.id ? undefined : current));
                }}
                onDrop={(event) => {
                  if (!dragged) return;
                  event.preventDefault();
                  reorder(dragged, index);
                  finishDrag();
                }}
              >
                <TagEditorRow
                  value={value}
                  colors={colors}
                  icons={icons}
                  actions={actions}
                  actionsLabel={actionsLabel}
                  readOnly={readOnly}
                  isDefault={value.id === defaultValue?.id}
                  editing={typeof editing === "object" && editing.id === value.id && !readOnly}
                  onEdit={() => setEditing({ id: value.id })}
                  onFinish={(name) => {
                    if (name && name !== value.name) update(value.id, { name });
                    setEditing((current) =>
                      typeof current === "object" && current.id === value.id ? undefined : current,
                    );
                  }}
                  onChange={(patch) => update(value.id, patch)}
                  onDelete={() => setDeleting(value)}
                  reorder={
                    <IconButton
                      aria-label={`Reorder ${value.name}`}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                      className="pstdio-tag-icon-button pstdio-tag-grip"
                      data-variant="ghost"
                      draggable={!readOnly}
                      disabled={readOnly}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", value.id);
                        setDragged(value.id);
                      }}
                      onDragEnd={finishDrag}
                      onKeyDown={(event) => {
                        if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                        event.preventDefault();
                        const grip = event.currentTarget;
                        reorder(value.id, index + (event.key === "ArrowUp" ? -1 : 1));
                        requestAnimationFrame(() => grip.focus({ preventScroll: true }));
                      }}
                    >
                      <GripVertical aria-hidden="true" data-pstdio-icon="small" />
                    </IconButton>
                  }
                />
              </li>
            );
          })}
        </ul>
        {!readOnly && (
          <Button
            ref={addButton}
            className="pstdio-tag-add"
            data-variant="ghost"
            onClick={() => {
              const id = crypto.randomUUID();
              onValuesChange([
                ...values,
                { id, name: addName, color: colors.find(({ id }) => id === "blue")?.id ?? colors[0]?.id ?? "" },
              ]);
              setEditing({ id });
            }}
          >
            <Plus aria-hidden="true" data-pstdio-icon="small" /> {addLabel}
          </Button>
        )}
        {defaultValue && values.length > 0 && (
          <div className="pstdio-tag-default">
            <span>Default value</span>
            <Menu>
              <MenuTrigger aria-label="Default value" className="pstdio-tag-default-trigger" disabled={readOnly}>
                <span>{preferred?.name ?? "None"}</span>
                <ChevronDown aria-hidden="true" data-pstdio-icon="small" />
              </MenuTrigger>
              <MenuContent className="pstdio-collection-menu">
                <MenuRadioGroup value={defaultValue.id ?? ""} onValueChange={defaultValue.onChange}>
                  {values.map(({ id, name }) => (
                    <MenuRadioItem key={id} value={id} closeOnSelect>
                      <MenuItemIndicator>
                        <Check aria-hidden="true" />
                      </MenuItemIndicator>
                      {name}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
          </div>
        )}
      </div>
      <span data-slot="visually-hidden" role="status">
        {announcement}
      </span>
      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(undefined);
        }}
      >
        <AlertDialogContent initialFocus={() => cancel.current}>
          <AlertDialogTitle>Delete tag option?</AlertDialogTitle>
          <AlertDialogDescription>Remove “{deleting?.name}”?</AlertDialogDescription>
          <div className="pstdio-tag-dialog-actions">
            <AlertDialogClose ref={cancel}>Cancel</AlertDialogClose>
            <Button data-variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
