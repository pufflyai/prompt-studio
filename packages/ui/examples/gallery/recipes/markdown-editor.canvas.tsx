import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { CollaborativeMarkdownEditorExamples } from "./markdown-editor/collaborative-markdown-editor";
import { LazyMarkdownEditorExamples } from "./markdown-editor/lazy-markdown-editor";
import { MarkdownEditorExamples } from "./markdown-editor/markdown-editor";
import { MarkdownEditorCollaborationExamples } from "./markdown-editor/markdown-editor-collaboration";
import { MarkdownEditorDocumentSizesExamples } from "./markdown-editor/markdown-editor-document-sizes";
import { MarkdownEditorDocumentTypographyExamples } from "./markdown-editor/markdown-editor-document-typography";
import { MarkdownEditorLosslessExamples } from "./markdown-editor/markdown-editor-lossless";
import { MarkdownEditorPresenceExamples } from "./markdown-editor/markdown-editor-presence";
import { MarkdownEditorTablesExamples } from "./markdown-editor/markdown-editor-tables";

export default {
  title: "Design system/Recipes/Markdown editor",
  description: "Markdown editing, tables, collaboration, and presence.",
} satisfies CanvasMeta;

export const Overview = {
  name: "Markdown editor",
  render: () => <Gallery title="Markdown editor" example={MarkdownEditorExamples} />,
} satisfies CanvasFrame;

export const Collaboration = {
  render: () => <Gallery title="Collaboration" example={MarkdownEditorCollaborationExamples} />,
} satisfies CanvasFrame;

export const SourcePreservation = {
  render: () => <Gallery title="Source preservation" example={MarkdownEditorLosslessExamples} />,
} satisfies CanvasFrame;

export const Presence = {
  render: () => <Gallery title="Presence" example={MarkdownEditorPresenceExamples} />,
} satisfies CanvasFrame;

export const Tables = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={MarkdownEditorTablesExamples} />,
} satisfies CanvasFrame;

export const CollaborativeEditor = {
  render: () => <Gallery title="Collaborative editor" example={CollaborativeMarkdownEditorExamples} />,
} satisfies CanvasFrame;

export const LazyEditor = {
  render: () => <Gallery title="Lazy editor" example={LazyMarkdownEditorExamples} />,
} satisfies CanvasFrame;

export const DocumentTypography = {
  name: "Document typography",
  description:
    "Rich text in a theme that sets `pstdio.uiCore.documentFontFamily` and `displayFontFamily` to Georgia and `textLink.foreground` to violet. Switch the frame's theme to compare with the defaults.",
  defaultTheme: "document-serif",
  render: () => <Gallery title="Document typography" example={MarkdownEditorDocumentTypographyExamples} />,
} satisfies CanvasFrame;

export const DocumentSizes = {
  name: "Document sizes",
  description:
    "Rich text in a theme that sets the `pstdio.uiCore` document sizes: 16px paragraphs at 1.75 line height, 30, 22 and 18px headings, weight 600. Switch the frame's theme to compare with the defaults: 14px paragraphs and medium-weight headings.",
  defaultTheme: "document-sizes",
  render: () => <Gallery title="Document sizes" example={MarkdownEditorDocumentSizesExamples} />,
} satisfies CanvasFrame;
