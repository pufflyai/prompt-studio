import { Button, TagEditor, type TagEditorValue } from "@pstdio/ui-core/components";
import { BookOpen, Bug, Check, Circle, CircleDashed, CircleDot, Flag, Flame, Grip, Sparkles } from "lucide-react";
import { useState } from "react";

const colors = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"].map((id) => ({
  id,
  label: id[0].toUpperCase() + id.slice(1),
  color: `var(--pstdio-tag-${id})`,
}));

const icons = [
  { id: "flag", label: "Flag", icon: <Flag aria-hidden="true" /> },
  { id: "bug", label: "Bug", icon: <Bug aria-hidden="true" /> },
  { id: "sparkles", label: "Sparkles", icon: <Sparkles aria-hidden="true" /> },
  { id: "book-open", label: "Book open", icon: <BookOpen aria-hidden="true" /> },
  { id: "circle", label: "Circle", icon: <Circle aria-hidden="true" /> },
  { id: "circle-dashed", label: "Dashed circle", icon: <CircleDashed aria-hidden="true" /> },
  { id: "circle-dot", label: "Circle dot", icon: <CircleDot aria-hidden="true" /> },
  { id: "grip", label: "Grip", icon: <Grip aria-hidden="true" /> },
  { id: "flame", label: "Flame", icon: <Flame aria-hidden="true" /> },
  { id: "check", label: "Check", icon: <Check aria-hidden="true" /> },
];

const initial: { title: string; defaultId: string; values: TagEditorValue[] } = {
  title: "Status",
  defaultId: "queued",
  values: [
    { id: "queued", name: "Queued", color: "gray", icon: "circle-dashed", actions: ["create"] },
    { id: "running", name: "Running", color: "blue", icon: "circle-dot" },
    { id: "review", name: "Needs review", color: "yellow", icon: "flag" },
    { id: "done", name: "Done", color: "green", icon: "check", actions: ["archive_all"] },
  ],
};

export const TagEditorExample = () => {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <TagEditor
      title={draft.title}
      onTitleChange={(title) => setDraft((current) => ({ ...current, title }))}
      values={draft.values}
      onValuesChange={(values) => setDraft((current) => ({ ...current, values }))}
      colors={colors}
      icons={icons}
      actionsLabel="Commands"
      actions={[
        { id: "create", label: "Create" },
        { id: "archive_all", label: "Archive all" },
      ]}
      defaultValue={{
        id: draft.defaultId,
        onChange: (defaultId) => setDraft((current) => ({ ...current, defaultId })),
      }}
      addLabel="Add state"
      addName="New status"
      headerActions={
        <div className="pstdio-tag-dialog-actions">
          {dirty && (
            <Button data-variant="ghost" onClick={() => setDraft(saved)}>
              Reset
            </Button>
          )}
          <Button data-variant="solid" disabled={!dirty} onClick={() => setSaved(draft)}>
            Save
          </Button>
        </div>
      }
    />
  );
};
