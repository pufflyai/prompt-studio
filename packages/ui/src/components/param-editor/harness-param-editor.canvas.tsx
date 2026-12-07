import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { composePreview } from "@pstdio/canvas";
import { useState } from "react";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";
import { ScopedDialog as Dialog } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { HarnessParamEditor } from "./harness-param-editor";
import type { HarnessParamValues } from "./harness-param-values";
import { ParamEditor } from "./param-editor";
import type { SelectionParam } from "./param-editor.types";

const codexSchema = {
  collaboration_mode: {
    type: "select" as const,
    control: "command" as const,
    label: "Collaboration",
    defaultValue: "default",
    options: [
      { label: "Default", value: "default" },
      { label: "Planning", value: "plan" },
    ],
  },
  model_reasoning_effort: {
    type: "select" as const,
    label: "Reasoning effort",
    defaultValue: "medium",
    options: [
      { label: "None", value: "none", icon: "CircleSlash" },
      { label: "Minimal", value: "minimal", icon: "level-low" },
      { label: "Low", value: "low", icon: "level-low" },
      { label: "Medium", value: "medium", icon: "level-mid" },
      { label: "High", value: "high", icon: "level-high" },
      { label: "XHigh", value: "xhigh", icon: "level-xhigh" },
      { label: "Max", value: "max", icon: "flame" },
    ],
  },
  model_reasoning_summary: {
    type: "select" as const,
    label: "Summary",
    defaultValue: "auto",
    options: [
      { label: "Auto", value: "auto", icon: "Sparkles" },
      { label: "Concise", value: "concise", icon: "AlignLeft" },
      { label: "Detailed", value: "detailed", icon: "FileText" },
    ],
  },
  dryRun: {
    type: "boolean" as const,
    label: "Dry run",
    defaultValue: false,
  },
};
const runAttemptSelections: SelectionParam[] = [
  {
    id: "model",
    name: "Model",
    type: "selection",
    defaultValue: "gpt-5.3-codex",
    searchable: true,
    searchPlaceholder: "Search models…",
    options: [
      { id: "gpt-5.3-codex", name: "GPT-5.3 Codex", icon: "Cpu" },
      { id: "gpt-5.2-codex", name: "GPT-5.2 Codex", icon: "Cpu" },
    ],
    group: {
      id: "harness",
      name: "Harness",
      defaultValue: "codex",
      options: [
        { id: "codex", name: "Codex", icon: "Terminal" },
        { id: "claude-code", name: "Claude Code", icon: "Terminal" },
      ],
    },
  },
  {
    id: "workspace",
    name: "Workspace",
    type: "selection",
    defaultValue: "PS-10_A1",
    searchable: true,
    searchPlaceholder: "Search workspaces…",
    options: [
      { id: "PS-10_A1", name: "PS-10_A1", icon: "GitBranch" },
      { id: "PS-9_A1", name: "PS-9_A1", icon: "GitBranch" },
    ],
    group: {
      id: "repository",
      name: "Repository",
      defaultValue: "prompt-studio",
      options: [{ id: "prompt-studio", name: "prompt-studio", icon: "FolderGit2" }],
    },
  },
];
const runAttemptMode: SelectionParam = {
  id: "mode",
  name: "Mode",
  type: "selection",
  defaultValue: "worktree",
  options: [
    { id: "worktree", name: "Worktree", icon: "git-branch" },
    { id: "current_branch", name: "Current branch", icon: "git-commit-horizontal" },
  ],
};
const HarnessParamEditorStory = (props: {
  initial?: HarnessParamValues;
  defaults?: HarnessParamValues;
  schema?: typeof codexSchema;
  showCommandParams?: boolean;
}) => {
  const { initial, defaults, schema, showCommandParams } = props;
  const [overrides, setOverrides] = useState<HarnessParamValues>(initial ?? {});

  return (
    <div
      style={{
        maxWidth: "640px",
        padding: "calc(var(--ui-spacing) * 4)",
        backgroundColor: "var(--ui-background)",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    >
      <HarnessParamEditor
        schema={schema ?? codexSchema}
        defaults={defaults ?? { model_reasoning_effort: "medium", model_reasoning_summary: "auto", dryRun: false }}
        showCommandParams={showCommandParams}
        overrides={overrides}
        onOverridesChange={setOverrides}
      />
    </div>
  );
};
const meta: CanvasMeta<typeof HarnessParamEditorStory> = {
  title: "UI V1/Design system/Patterns/Parameter editor/Harness run options",
  component: HarnessParamEditorStory,
};
export default {
  title: "UI V1/Design system/Patterns/Parameter editor/Harness run options",
  fullscreen: true,
};
type Story = CanvasFrame<typeof HarnessParamEditorStory>;
const Defaults: Story = {
  id: "components-param-editor-harness-run-options--defaults",
};
const WithOverrides: Story = {
  id: "components-param-editor-harness-run-options--with-overrides",
  args: {
    initial: { model_reasoning_effort: "high", dryRun: true },
  },
};
const CustomProjectDefaults: Story = {
  id: "components-param-editor-harness-run-options--custom-project-defaults",
  args: {
    defaults: { model_reasoning_effort: "low", model_reasoning_summary: "concise", dryRun: false },
  },
};
const ModelSpecificEffortLevels: Story = {
  id: "components-param-editor-harness-run-options--model-specific-effort-levels",
  args: {
    schema: {
      ...codexSchema,
      model_reasoning_effort: {
        ...codexSchema.model_reasoning_effort,
        defaultValue: "high",
        options: [
          { label: "Low", value: "low", icon: "level-low" },
          { label: "Medium", value: "medium", icon: "level-mid" },
          { label: "High", value: "high", icon: "level-high" },
        ],
      },
    },
    defaults: { model_reasoning_effort: "high", model_reasoning_summary: "auto", dryRun: false },
  },
};
const Narrow: Story = {
  id: "components-param-editor-harness-run-options--narrow",
  decorators: [
    (Story) => (
      <div style={{ width: "240px" }}>
        <Story />
      </div>
    ),
  ],
};
// The run attempt modal renders this editor inside a dialog, so its options must remain
// clickable there as well as in a standalone form.
const InsideDialog: Story = {
  id: "components-param-editor-harness-run-options--inside-dialog",
  args: { showCommandParams: false },
  fullscreen: true,
  decorators: [
    (Story) => (
      <Dialog.Root open modal size="lg">
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Run attempt</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <div className="pstdio-stack" style={{ gap: 0 }}>
                  <ParamEditor
                    params={runAttemptSelections}
                    defaultValues={{
                      model: "gpt-5.3-codex",
                      harness: "codex",
                      workspace: "PS-10_A1",
                      repository: "prompt-studio",
                    }}
                  />
                  <Story />
                  <ParamEditor params={[runAttemptMode]} defaultValues={{ mode: "worktree" }} />
                </div>
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    ),
  ],
};

const Examples = createCanvasExampleNavigator(meta, {
  Defaults,
  WithOverrides,
  CustomProjectDefaults,
  ModelSpecificEffortLevels,
  Narrow,
});
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Defaults };

const DialogPreview = composePreview(InsideDialog, meta).Component;
const DialogPage = { name: "Inside dialog", fullscreen: true, render: () => <DialogPreview /> };

export { DialogPage as InsideDialog };
