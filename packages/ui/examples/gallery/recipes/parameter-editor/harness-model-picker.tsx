import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { HarnessModelPicker } from "@/components/param-editor/harness-model-picker";
import { createExamples } from "../../create-examples";

// Synthetic extension icons: harnesses show their extension's SVG.
const svgIcon = (body: string) =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${body}</svg>`)}`;
const codexIcon = svgIcon('<circle cx="8" cy="8" r="6" fill="#10a37f"/>');
const claudeIcon = svgIcon('<rect x="2" y="2" width="12" height="12" rx="3" fill="#d97757"/>');

const meta: CanvasMeta<typeof HarnessModelPicker> = {
  component: HarnessModelPicker,
  args: {
    label: "Supervisor model",
    harnessId: "codex",
    model: "small",
    harnesses: [
      { id: "codex", name: "Codex", icon: codexIcon },
      { id: "claude", name: "Claude Code", icon: claudeIcon },
    ],
    models: [
      { id: "small", name: "Small model" },
      { id: "large", name: "Large model" },
    ],
    onHarnessChange: () => {},
    onModelChange: () => {},
  },
  render: function Preview(args) {
    const [harnessId, setHarnessId] = useState(args.harnessId);
    const [model, setModel] = useState(args.model);
    return (
      <HarnessModelPicker
        {...args}
        harnessId={harnessId}
        model={model}
        onHarnessChange={setHarnessId}
        onModelChange={setModel}
      />
    );
  },
};
type Story = CanvasFrame<typeof HarnessModelPicker>;
const Default: Story = {
  id: "components-param-editor-harness-model-picker--default",
};
const Loading: Story = {
  id: "components-param-editor-harness-model-picker--loading",
  args: { models: [], loadingModels: true },
};
const UnavailableHarness: Story = {
  id: "components-param-editor-harness-model-picker--unavailable-harness",
  args: {
    harnesses: [
      { id: "codex", name: "Codex", icon: codexIcon },
      { id: "claude", name: "Claude Code", icon: claudeIcon, disabled: true },
    ],
  },
};

const NoExtensionIcon: Story = {
  id: "components-param-editor-harness-model-picker--no-extension-icon",
  args: { harnesses: [{ id: "codex", name: "Codex" }] },
};

export const HarnessModelPickerExamples = createExamples(meta, {
  Default,
  Loading,
  UnavailableHarness,
  NoExtensionIcon,
});
