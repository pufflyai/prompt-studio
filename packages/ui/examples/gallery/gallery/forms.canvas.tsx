import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ButtonExamples } from "./forms/button";
import { CheckboxExamples } from "./forms/checkbox";
import { CopyButtonExamples } from "./forms/copy-button";
import { DeleteIconButtonsExamples } from "./forms/delete-icon-buttons";
import { IconColorPickerExamples } from "./forms/icon-color-picker";
import { IconPickerExamples } from "./forms/icon-picker";
import { RadioExamples } from "./forms/radio";
import { SegmentedControlExamples } from "./forms/segmented-control";
import { SliderExamples } from "./forms/slider";
import { SwitchExamples } from "./forms/switch";
import { TagEditorExamples } from "./forms/tag-editor";

export default {
  title: "Design system/Gallery/Forms",
  description: "Buttons, choices, pickers, and tag editing.",
} satisfies CanvasMeta;

export const Button = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ButtonExamples} />,
} satisfies CanvasFrame;

export const Checkbox = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={CheckboxExamples} />,
} satisfies CanvasFrame;

export const CopyButton = {
  description:
    "Copies exact text and briefly shows Copied or a retry message. Pass a function as text to read changing content at click time. Extension webviews must declare clipboard.write.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={CopyButtonExamples} />,
} satisfies CanvasFrame;

export const DeleteIconButtons = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DeleteIconButtonsExamples} />,
} satisfies CanvasFrame;

export const IconColorPicker = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={IconColorPickerExamples} />,
} satisfies CanvasFrame;

export const IconPicker = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={IconPickerExamples} />,
} satisfies CanvasFrame;

export const Radio = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={RadioExamples} />,
} satisfies CanvasFrame;

export const SegmentedControl = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SegmentedControlExamples} />,
} satisfies CanvasFrame;

export const Slider = {
  render: () => <Gallery title="Slider" example={SliderExamples} />,
} satisfies CanvasFrame;

export const Switch = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SwitchExamples} />,
} satisfies CanvasFrame;

export const TagEditor = {
  render: () => <Gallery title="Tag editor" example={TagEditorExamples} />,
} satisfies CanvasFrame;
