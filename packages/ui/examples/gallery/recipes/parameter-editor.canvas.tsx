import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ActionInputExamples } from "./parameter-editor/action-input";
import { ColorInputExamples } from "./parameter-editor/color-input";
import { HarnessModelPickerExamples } from "./parameter-editor/harness-model-picker";
import { HarnessParamEditorExamples, HarnessParamEditorInDialog } from "./parameter-editor/harness-param-editor";
import { NumberInputExamples } from "./parameter-editor/number-input";
import { ParamEditorExamples } from "./parameter-editor/param-editor";
import { ParamEditorHorizontalExamples } from "./parameter-editor/param-editor-horizontal";
import { ParamEditorHorizontalResourcesExamples } from "./parameter-editor/param-editor-horizontal-resources";
import { ParamEditorInputsExamples } from "./parameter-editor/param-editor-inputs";
import { ParamEditorInspectorExamples } from "./parameter-editor/param-editor-inspector";
import { ParamEditorLabelExamples } from "./parameter-editor/param-editor-label";
import { ParamEditorMultilineExamples } from "./parameter-editor/param-editor-multiline";
import { ParamEditorSearchableGroupedExamples } from "./parameter-editor/param-editor-searchable-grouped";
import { ResourceInputExamples } from "./parameter-editor/resource-input";
import { SelectionInputExamples } from "./parameter-editor/selection-input";

export default {
  title: "Design system/Recipes/Parameter editor",
  description: "Parameter layouts, inputs, and harness run options.",
} satisfies CanvasMeta;

export const VerticalLayout = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorExamples} />,
} satisfies CanvasFrame;

export const HorizontalLayout = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorHorizontalExamples} />,
} satisfies CanvasFrame;

export const HorizontalResources = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorHorizontalResourcesExamples} />,
} satisfies CanvasFrame;

export const Inputs = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorInputsExamples} />,
} satisfies CanvasFrame;

export const Inspector = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorInspectorExamples} />,
} satisfies CanvasFrame;

export const Label = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorLabelExamples} />,
} satisfies CanvasFrame;

export const MultilineText = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorMultilineExamples} />,
} satisfies CanvasFrame;

export const SearchableGroupedSelection = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ParamEditorSearchableGroupedExamples} />,
} satisfies CanvasFrame;

export const HarnessModelPicker = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={HarnessModelPickerExamples} />,
} satisfies CanvasFrame;

export const Actions = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ActionInputExamples} />,
} satisfies CanvasFrame;

export const ColorInput = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ColorInputExamples} />,
} satisfies CanvasFrame;

export const NumberInput = {
  description: "Explore a numeric property's previews, completion, cancellation and retained authored input.",
  render: () => <Gallery title="Number input" example={NumberInputExamples} />,
} satisfies CanvasFrame;

export const ResourceInput = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResourceInputExamples} />,
} satisfies CanvasFrame;

export const Selection = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SelectionInputExamples} />,
} satisfies CanvasFrame;

export const HarnessRunOptions = {
  render: () => <Gallery title="Harness run options" example={HarnessParamEditorExamples} />,
} satisfies CanvasFrame;

export const HarnessRunOptionsInDialog = {
  name: "Harness run options in a dialog",
  description: "The run attempt modal renders this editor inside a dialog, so its options must stay clickable there.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={HarnessParamEditorInDialog} />,
} satisfies CanvasFrame;
