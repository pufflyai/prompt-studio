import { MarkdownEditorSkeleton } from "@pstdio/ui/lazy-markdown-editor";

export const FileRendererLoading = () => (
  <div
    style={{ width: "100%", height: "100%", minHeight: 0, overflow: "hidden", backgroundColor: "var(--ui-background)" }}
  >
    <MarkdownEditorSkeleton />
  </div>
);
