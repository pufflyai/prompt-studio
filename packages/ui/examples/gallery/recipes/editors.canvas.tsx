import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { CodeEditorExamples } from "./editors/code-editor";
import { DiffBubbleExamples } from "./editors/diff-bubble";
import { DiffDrawerExamples } from "./editors/diff-drawer";
import { DiffDrawerLoadingExamples } from "./editors/diff-drawer-loading";
import { DiffViewerExamples } from "./editors/diff-viewer";
import { DiffViewerScrollExamples } from "./editors/diff-viewer-scroll";
import { MermaidRendererExamples } from "./editors/mermaid-renderer";
import { PromptInputExamples } from "./editors/prompt-input";
import { PromptInputFocusExamples } from "./editors/prompt-input-focus";
import { StreamingMotionExamples } from "./editors/streaming-motion";

export default {
  title: "Design system/Recipes/Editors and diffs",
  description: "Code, prompt, and Mermaid editors, streaming motion, and diffs.",
} satisfies CanvasMeta;

export const CodeEditor = {
  render: () => <Gallery title="Code editor" example={CodeEditorExamples} />,
} satisfies CanvasFrame;

export const MermaidRenderer = {
  render: () => <Gallery title="Mermaid renderer" example={MermaidRendererExamples} />,
} satisfies CanvasFrame;

export const PromptEditor = {
  render: () => <Gallery title="Prompt editor" example={PromptInputExamples} />,
} satisfies CanvasFrame;

export const PromptEditorFocus = {
  name: "Prompt editor focus while loading",
  description:
    "Synthetic loading completes when the session row, tab or its Info explanation gets focus, or when Rename is selected. Keep chosen focus in an open menu; after selecting an action, the ready composer accepts input. Open the row menu with ContextMenu. The product adds no control or appearance.",
  render: () => <Gallery title="Prompt editor focus while loading" example={PromptInputFocusExamples} />,
} satisfies CanvasFrame;

export const StreamingMotion = {
  render: () => <Gallery title="Streaming motion" example={StreamingMotionExamples} />,
} satisfies CanvasFrame;

export const DiffViewer = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DiffViewerExamples} />,
} satisfies CanvasFrame;

export const DiffViewerScroll = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DiffViewerScrollExamples} />,
} satisfies CanvasFrame;

export const DiffBubble = {
  render: () => <Gallery title="Diff bubble" example={DiffBubbleExamples} />,
} satisfies CanvasFrame;

export const DiffPanel = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DiffDrawerExamples} />,
} satisfies CanvasFrame;

export const DiffPanelLoading = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DiffDrawerLoadingExamples} />,
} satisfies CanvasFrame;
