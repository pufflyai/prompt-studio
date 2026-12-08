/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  Button,
  createTreeController,
  Field,
  FieldLabel,
  Textarea,
  Tree,
  TreeItem,
  TreeItemLabel,
  TreeNameInput,
  TreeRowMenu,
} from "@pstdio/ui-core/components";
import { Pencil, Plus, StickyNote } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

const initialNotes = [
  { value: "meeting", label: "Meeting notes", body: "Review the prototype and capture feedback." },
  { value: "reading", label: "Reading list", body: "Look through the design system reference." },
];
const untitled = "Untitled";
const newNote = { value: "new-note", label: untitled, body: "" };

const noteToolbar = css({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "var(--pstdio-space-md)",
});
const noteAction = css({
  justifyContent: "flex-start",
  minInlineSize: 0,
  lineHeight: 1,
  "& > svg": {
    flex: "0 0 var(--pstdio-icon-size)",
    inlineSize: "var(--pstdio-icon-size)",
    blockSize: "var(--pstdio-icon-size)",
  },
});

export const NotesTree = () => {
  const [controller] = useState(createTreeController);
  const [notes, setNotes] = useState(initialNotes);
  const [value, setValue] = useState<string | null>(initialNotes[0].value);
  const [editing, setEditing] = useState<string>();
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<string>(null);
  const nextId = useRef(0);

  const active = notes.find((note) => note.value === value);
  const items = editing === newNote.value ? [...notes, newNote] : notes;

  useLayoutEffect(() => {
    if (editing || !restoreFocus.current) return;
    const target = restoreFocus.current;
    restoreFocus.current = null;
    if (target === newNote.value) addButton.current?.focus();
    else controller.focus(target);
  }, [controller, editing]);

  const finish = (target: string, restore: boolean) => {
    if (restore) restoreFocus.current = target;
    setEditing(undefined);
  };

  const rename = (id: string, text: string) => {
    if (id === newNote.value) {
      const note = { value: `note-${nextId.current++}`, label: text || untitled, body: "" };
      setNotes((previous) => [...previous, note]);
      setValue(note.value);
      finish(note.value, true);
    } else {
      if (text) setNotes((previous) => previous.map((note) => (note.value === id ? { ...note, label: text } : note)));
      finish(id, true);
    }
  };

  return (
    <>
      <div css={noteToolbar}>
        <Button
          ref={addButton}
          className="pstdio-action-compact"
          css={[noteAction]}
          disabled={editing === newNote.value}
          onClick={() => setEditing(newNote.value)}
        >
          <Plus data-pstdio-icon="base" aria-hidden="true" /> New note
        </Button>
        <Button
          className="pstdio-action-compact"
          css={[noteAction]}
          disabled={!active || editing !== undefined}
          onClick={() => active && setEditing(active.value)}
        >
          <Pencil data-pstdio-icon="base" aria-hidden="true" /> Rename
        </Button>
      </div>
      <Tree
        aria-label="Notebook"
        className="pstdio-tree"
        data-flat
        items={items}
        controller={controller}
        value={value}
        onValueChange={setValue}
      >
        {items.map((note) => {
          const render = (
            <TreeItem
              value={note.value}
              aria-label={note.label}
              aria-keyshortcuts="F2 Shift+F10 ContextMenu"
              onKeyDown={(event) => {
                if (event.key !== "F2") return;
                event.preventDefault();
                setEditing(note.value);
              }}
            />
          );
          const contents = (
            <TreeItemLabel onDoubleClick={() => setEditing(note.value)}>
              <StickyNote data-pstdio-icon="base" aria-hidden="true" />
              {editing === note.value ? (
                <TreeNameInput
                  label="Note title"
                  value={note.value === newNote.value ? undefined : note.label}
                  placeholder={untitled}
                  onConfirm={(text) => rename(note.value, text)}
                  onCancel={(restore) => finish(note.value, restore)}
                />
              ) : (
                <span>{note.label}</span>
              )}
            </TreeItemLabel>
          );
          return (
            <TreeRowMenu
              key={note.value}
              render={render}
              disabled={editing === note.value}
              actions={[
                {
                  label: "Rename note",
                  icon: Pencil,
                  run: () => requestAnimationFrame(() => setEditing(note.value)),
                },
              ]}
            >
              {contents}
            </TreeRowMenu>
          );
        })}
      </Tree>
      {active && (
        <Field>
          <FieldLabel css={{ overflowWrap: "anywhere" }}>{active.label}</FieldLabel>
          <Textarea
            rows={1}
            value={active.body}
            placeholder="Write a note…"
            onChange={(event) => {
              const body = event.currentTarget.value;
              setNotes((previous) => previous.map((note) => (note.value === active.value ? { ...note, body } : note)));
            }}
          />
        </Field>
      )}
    </>
  );
};
