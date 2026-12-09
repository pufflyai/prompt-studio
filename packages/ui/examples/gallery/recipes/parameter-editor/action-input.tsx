import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ActionInput } from "@/components/param-editor/inputs/action-input";
import { createExamples } from "../../create-examples";

const run = { id: "run", name: "Run" };
const meta = {
  component: ActionInput,
  args: {
    id: "action",
    name: "Action",
    defaultValue: "run",
    options: [run],
    presentation: "horizontal",
    onChange: () => {},
  },
} satisfies CanvasMeta<typeof ActionInput>;
type Story = CanvasFrame<typeof meta>;
const RepeatSelectedAction: Story = {
  id: "patterns-param-editor-actions--repeat-selected-action",
};
const OnlyActiveActionEnabled: Story = {
  id: "patterns-param-editor-actions--only-active-action-enabled",
  args: { options: [run, { id: "stop", name: "Stop", disabled: true }] },
};
const ReadOnly: Story = {
  id: "patterns-param-editor-actions--read-only",
  args: { readOnly: true },
};
const NoEnabledActions: Story = {
  id: "patterns-param-editor-actions--no-enabled-actions",
  args: { options: [{ ...run, disabled: true }] },
};

export const ActionInputExamples = createExamples(meta, {
  RepeatSelectedAction,
  OnlyActiveActionEnabled,
  ReadOnly,
  NoEnabledActions,
});
