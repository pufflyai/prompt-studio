import { Button, Flex } from "@chakra-ui/react";
import { CircleDashed, Diamond, Hexagon, Square, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { SegmentedControl } from "@/components/primitives/segmented-control";
import { TagEditor } from "./tag-editor";
import type { TagEditorValue } from "./tag-editor.types";
import { TagEditorHeading } from "./tag-editor-heading";
import { TagEditorSaveBar } from "./tag-editor-save-bar";

type StoryFn = () => ReactNode;
const initialItems = [
  { id: "low", name: "Low", color: "gray", icon: "level-low", sortOrder: 10 },
  { id: "medium", name: "Medium", color: "yellow", icon: "level-mid", sortOrder: 20 },
  { id: "high", name: "High", color: "orange", icon: "level-high", sortOrder: 30 },
  { id: "urgent", name: "Urgent", color: "red", icon: "flame", sortOrder: 40 },
] satisfies TagEditorValue[];
const customIcons = [
  { value: null, label: "circle", icon: CircleDashed },
  { value: "diamond", label: "diamond", icon: Diamond },
  { value: "hexagon", label: "hexagon", icon: Hexagon },
  { value: "square", label: "square", icon: Square },
];
const meta = {
  title: "UI V1/Design system/Components/Forms/Tag editor",
  component: TagEditor,
  decorators: [
    (Story: StoryFn) => (
      <div style={{ padding: "var(--pstdio-space-2xl)", background: "var(--ui-background)", maxWidth: "720px" }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
export const WithIcons = {
  id: "components-inputs-tag-editor--with-icons",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(initialItems);
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <TagEditor title="Priority" values={values} onValuesChange={setValues} />
        <TagEditorSaveBar hasChanges onSave={() => undefined} onReset={() => setValues(initialItems)} />
      </div>
    );
  },
};
/** The Save control stays outside the scrolling tag definitions. */
export const FixedSettingsHeader = {
  id: "components-inputs-tag-editor--fixed-settings-header",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(
      Array.from({ length: 20 }, (_, index) => ({
        id: String(index),
        name: `Option ${index + 1}`,
        color: "blue",
        sortOrder: index,
      })),
    );
    return (
      <div className="pstdio-stack" style={{ height: "360px", minHeight: 0, gap: 0 }}>
        <Flex layerStyle="settingsHeader" flexShrink="0" justifyContent="space-between" alignItems="center">
          <TagEditorHeading hasChanges>Ticket tags</TagEditorHeading>
          <TagEditorSaveBar hasChanges onSave={() => undefined} onReset={() => undefined} />
        </Flex>
        <ScrollArea contentProps={{ style: { padding: "var(--pstdio-space-lg)" } }} style={{ flex: 1, minHeight: 0 }}>
          <TagEditor title="Track" values={values} onValuesChange={setValues} />
        </ScrollArea>
      </div>
    );
  },
};
export const Hover = {
  id: "components-inputs-tag-editor--hover",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(initialItems);
    return <TagEditor title="Priority" values={values} onValuesChange={setValues} />;
  },
};
export const Renaming = {
  id: "components-inputs-tag-editor--renaming",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>([
      { id: "new-priority", name: "New option", color: "blue", icon: "circle", sortOrder: 0, isNew: true },
      ...initialItems,
    ]);
    return <TagEditor title="Priority" values={values} onValuesChange={setValues} />;
  },
};
export const ExternalReset = {
  id: "components-inputs-tag-editor--external-reset",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(initialItems);
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <TagEditor title="Priority" values={values} onValuesChange={setValues} />
        <Button size="sm" alignSelf="flex-start" onClick={() => setValues(initialItems)}>
          Reset
        </Button>
      </div>
    );
  },
};
export const Dragging = {
  id: "components-inputs-tag-editor--dragging",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(initialItems);
    return <TagEditor title="Priority" values={values} onValuesChange={setValues} />;
  },
};
/** Mirrors the design's editor composite: a mode toggle and delete in the header. */
export const WithHeaderActions = {
  id: "components-inputs-tag-editor--with-header-actions",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>(initialItems);
    const [mode, setMode] = useState("single_select");
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <TagEditor
          title="Priority"
          values={values}
          onValuesChange={setValues}
          headerActions={
            <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
              <SegmentedControl
                value={mode}
                onValueChange={setMode}
                aria-label="Selection mode"
                options={[
                  { value: "single_select", label: "Single" },
                  { value: "multi_select", label: "Multiple" },
                ]}
              />
              <Button size="xs" variant="destructive-ghost" aria-label="Delete tag">
                <Trash2 size={14} />
              </Button>
            </div>
          }
        />
        <TagEditorSaveBar hasChanges onSave={() => undefined} onReset={() => setValues(initialItems)} />
      </div>
    );
  },
};
export const WithStatusGlyphs = {
  id: "components-inputs-tag-editor--with-status-glyphs",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>([
      { id: "backlog", name: "Backlog", color: "gray", icon: "status-backlog", sortOrder: 10 },
      { id: "todo", name: "Todo", color: "blue", icon: "status-todo", sortOrder: 20 },
      { id: "progress", name: "In progress", color: "yellow", icon: "status-progress", sortOrder: 30 },
      { id: "review", name: "In review", color: "purple", icon: "status-review", sortOrder: 40 },
      { id: "done", name: "Done", color: "green", icon: "status-done", sortOrder: 50 },
      { id: "canceled", name: "Canceled", color: "red", icon: "status-canceled", sortOrder: 60 },
    ]);
    return <TagEditor title="Status" values={values} onValuesChange={setValues} />;
  },
};
export const WithDefault = {
  id: "components-inputs-tag-editor--with-default",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>([
      { id: "todo", name: "todo", color: "gray", sortOrder: 10, isDefault: true },
      { id: "doing", name: "doing", color: "blue", sortOrder: 20 },
      { id: "done", name: "done", color: "green", sortOrder: 30 },
    ]);
    return (
      <TagEditor
        title="Attempt statuses"
        description="Manage status options used for workspace attempt workflows."
        values={values}
        onValuesChange={setValues}
        onSetDefault={(value) => setValues(values.map((status) => ({ ...status, isDefault: status.id === value.id })))}
        showDefault
        showIcons={false}
      />
    );
  },
};
export const WithActions = {
  id: "components-inputs-tag-editor--with-actions",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>([
      {
        id: "backlog",
        name: "backlog",
        color: "gray",
        sortOrder: 10,
        isDefault: true,
        actions: ["create"],
      },
      { id: "ready", name: "ready", color: "green", sortOrder: 20, actions: [] },
      { id: "done", name: "done", color: "green", sortOrder: 30, actions: ["archive_all"] },
    ]);
    return (
      <TagEditor
        title="Ticket statuses"
        description="Manage status values and the commands each one offers."
        values={values}
        onValuesChange={setValues}
        actionOptions={[
          { value: "create", label: "Create" },
          { value: "archive_all", label: "Archive all" },
        ]}
        actionsLabel="Commands"
        showDefault
        showIcons={false}
        onSetDefault={(value) => setValues(values.map((status) => ({ ...status, isDefault: status.id === value.id })))}
      />
    );
  },
};
export const ReadOnly = {
  id: "components-inputs-tag-editor--read-only",
  render: () => <TagEditor title="Release statuses" values={initialItems} onValuesChange={() => undefined} readOnly />,
};
export const CustomPickerOptions = {
  id: "components-inputs-tag-editor--custom-picker-options",
  render: () => {
    const [values, setValues] = useState<TagEditorValue[]>([
      { id: "vip", name: "vip", color: "pink", icon: "diamond", sortOrder: 10 },
      { id: "internal", name: "internal", color: "teal", icon: "hexagon", sortOrder: 20 },
    ]);
    return (
      <TagEditor
        title="Ticket tags"
        description="Manage tag values with a custom palette."
        values={values}
        onValuesChange={setValues}
        colorOptions={["pink", "teal", "cyan", "purple"]}
        iconOptions={customIcons}
        addLabel="Add value"
        addName="New value"
      />
    );
  },
};
