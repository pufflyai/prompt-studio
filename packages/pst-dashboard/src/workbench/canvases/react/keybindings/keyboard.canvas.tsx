import { frame, variants } from "../../example-frame";
import * as KeyboardExamples from "./keyboard.examples";

export default { title: "Product/Workbench/Navigation/Keyboard navigation" };

export const CrowdedTabs = {
  name: "Keyboard shortcuts",
  description:
    "Hold Command and Option on Mac or Control and Alt elsewhere to preview shortcuts in tooltips without widening tabs.",
  fullscreen: true,
  ...variants(KeyboardExamples.default, {
    "Crowded tabs": KeyboardExamples.CrowdedTabs,
    "Shortcut preview": KeyboardExamples.ShortcutPreview,
    "Keyboard bubble": KeyboardExamples.KeyboardBubble,
    "Expanded bubble": KeyboardExamples.ExpandedBubble,
    "Target selection": KeyboardExamples.TargetSelection,
    "Shortcut reference": KeyboardExamples.ShortcutReference,
  }),
};

export const VisiblePanels = {
  name: "Visible panels",
  fullscreen: true,
  ...frame(KeyboardExamples.default, KeyboardExamples.VisiblePanels),
};
