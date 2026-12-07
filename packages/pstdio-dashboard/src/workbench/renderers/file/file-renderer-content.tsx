import type { FileSourcePosition } from "@pstdio/sdk/extensions";
import { AlertMessage, EmptyState } from "@pstdio/ui";
import { CodeEditor } from "@pstdio/ui/diff";
import type { MarkdownEditorProps } from "@pstdio/ui/rich-text";
import { type ReactNode, type RefObject, Suspense, useLayoutEffect } from "react";
import type { NativeTextPresentation } from "../../extension-host/bridge/native-text-presentation";
import type { FileRendererContent } from "../../model";
import type { NativeDocumentSession } from "../../model/native-documents/native-document-session";
import type { WorkbenchPresence } from "../../model/presence/workbench-presence";
import { FileRendererLoading } from "./file-renderer-loading";
import { resolveFileRendererPresentation } from "./file-renderer-presentation";
import { MarkdownFileContent } from "./markdown-file-content";

export interface FileRendererContentViewProps {
  content: FileRendererContent | null;
  presence: WorkbenchPresence;
  open: boolean;
  position?: FileSourcePosition;
  editorKey: string;
  focusOnOpen?: (root: HTMLElement) => boolean;
  errorNotice: ReactNode;
  contributionCanSave: boolean;
  selectionToolbar?: MarkdownEditorProps["selectionToolbar"];
  onSourceSelection?: MarkdownEditorProps["onSourceSelection"];
  onActiveSectionChange?: (sectionId: string | null) => void;
  onChange: (value: string) => void;
  rendererRef: RefObject<HTMLDivElement | null>;
  sectionNavigation?: {
    anchors: Array<{ id: string; heading: string; occurrence?: number }>;
    targetId: string;
  };
  title: string;
  connectDocument?: () => NativeDocumentSession;
  connectText?: () => NativeTextPresentation;
}

export const FileRendererContentView = (props: FileRendererContentViewProps) => {
  const {
    content,
    position,
    editorKey,
    errorNotice,
    contributionCanSave,
    onChange,
    rendererRef,
    sectionNavigation,
    title,
  } = props;
  useLayoutEffect(() => {
    if (!editorKey || sectionNavigation) return;
    const node = rendererRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      let current = node.parentElement;
      while (current) {
        const overflowY = getComputedStyle(current).overflowY;
        if (["auto", "scroll", "overlay"].includes(overflowY) && current.scrollHeight > current.clientHeight) {
          current.scrollTop = 0;
        }
        current = current.parentElement;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editorKey, sectionNavigation, rendererRef]);
  if (!content) return <FileRendererLoading />;
  const presentation = resolveFileRendererPresentation(content, contributionCanSave);
  const positionNotice =
    position && presentation.kind !== "code" && presentation.kind !== "empty" ? (
      <AlertMessage status="info" title="Source location unavailable">
        This preview does not support source line selection.
      </AlertMessage>
    ) : null;

  if (presentation.kind === "empty") {
    return (
      <div
        className="dashboard-stack"
        style={{ height: "100%", minHeight: 0, backgroundColor: "var(--ui-background)" }}
      >
        {positionNotice}
        <EmptyState
          style={{ flex: 1, minHeight: 0 }}
          title={content.emptyState?.title ?? "Select a file"}
          description={content.emptyState?.description}
        />
        {errorNotice}
      </div>
    );
  }

  if (presentation.kind === "image") {
    if (!content.dataUrl) {
      return (
        <div
          className="dashboard-row"
          style={{
            justifyContent: "center",
            height: "100%",
            minHeight: 0,
            backgroundColor: "var(--ui-background)",
            padding: "var(--pstdio-space-xl)",
          }}
        >
          <p style={{ color: "var(--ui-muted-foreground)" }}>This image preview is unavailable.</p>
        </div>
      );
    }
    return (
      <div
        className="dashboard-stack"
        style={{ height: "100%", minHeight: 0, backgroundColor: "var(--ui-background)" }}
      >
        {positionNotice}
        <div
          ref={rendererRef}
          className="dashboard-row"
          style={{
            justifyContent: "center",
            flex: "1",
            minHeight: 0,
            padding: "var(--pstdio-space-xl)",
            overflow: "auto",
          }}
        >
          <img
            src={content.dataUrl}
            alt={content.fileName ?? title}
            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
          />
        </div>
        {errorNotice}
      </div>
    );
  }

  if (presentation.kind === "code") {
    return (
      <div
        className="dashboard-stack"
        style={{ height: "100%", minHeight: 0, backgroundColor: "var(--ui-background)" }}
      >
        {positionNotice}
        <div style={{ flex: "1", minHeight: 0 }}>
          <Suspense fallback={<FileRendererLoading />}>
            <CodeEditor
              key={editorKey}
              language={presentation.language}
              position={position}
              fileName={content.fileName}
              defaultCode={content.content ?? ""}
              isEditable={presentation.isEditable}
              showLineNumbers
              onChange={presentation.isEditable ? onChange : undefined}
            />
          </Suspense>
        </div>
        {errorNotice}
      </div>
    );
  }

  return (
    <MarkdownFileContent
      {...props}
      content={content}
      editable={presentation.isEditable}
      positionNotice={positionNotice}
    />
  );
};
