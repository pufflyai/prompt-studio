import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import type { ReactNode } from "react";
import type { FileRendererContent } from "../../model";
import type { FileRendererContentViewProps } from "./file-renderer-content";
import { NativeMarkdownFileEditor } from "./native-markdown-file-editor";
import { PublicMarkdownFileEditor } from "./public-markdown-file-editor";

interface MarkdownFileContentProps extends Omit<FileRendererContentViewProps, "content"> {
  content: FileRendererContent;
  editable: boolean;
  positionNotice: ReactNode;
}

export const MarkdownFileContent = (props: MarkdownFileContentProps) => {
  const {
    content,
    editable,
    positionNotice,
    rendererRef,
    editorKey,
    focusOnOpen,
    connectText,
    connectDocument,
    presence,
    open,
    sectionNavigation,
    onActiveSectionChange,
    errorNotice,
    onChange,
  } = props;
  if (connectText && (content.textDocument || content.documentSource)) {
    return (
      <div
        ref={rendererRef}
        className="dashboard-stack"
        style={{ height: "100%", minHeight: 0, backgroundColor: "var(--ui-background)" }}
      >
        {positionNotice}
        <PublicMarkdownFileEditor
          key={editorKey}
          connect={connectText}
          focusOnOpen={focusOnOpen}
          open={open}
          placeholder={content.placeholder ?? "Write…"}
          sectionNavigation={sectionNavigation}
          selectionToolbar={props.selectionToolbar}
          onSourceSelection={props.onSourceSelection}
          onActiveSectionChange={onActiveSectionChange}
          errorNotice={errorNotice}
        />
      </div>
    );
  }
  if (editable && connectDocument && content.documentSource) {
    return (
      <div
        ref={rendererRef}
        className="dashboard-stack"
        style={{ height: "100%", minHeight: 0, backgroundColor: "var(--ui-background)" }}
      >
        {positionNotice}
        <NativeMarkdownFileEditor
          key={editorKey}
          connect={connectDocument}
          focusOnOpen={focusOnOpen}
          presence={presence}
          open={open}
          placeholder={content.placeholder ?? "Write…"}
          sectionNavigation={sectionNavigation}
          selectionToolbar={props.selectionToolbar}
          onSourceSelection={props.onSourceSelection}
          onActiveSectionChange={onActiveSectionChange}
          errorNotice={errorNotice}
        />
      </div>
    );
  }
  return (
    <div
      ref={rendererRef}
      className="dashboard-stack"
      style={{ height: "100%", minHeight: 0, overflow: "hidden", backgroundColor: "var(--ui-background)" }}
    >
      {positionNotice}
      <div style={{ flex: "1", minHeight: 0, overflowY: "auto" }}>
        <LazyMarkdownEditor
          key={editorKey}
          selectionToolbar={props.selectionToolbar}
          defaultState={content.content ?? ""}
          focusOnOpen={focusOnOpen}
          isEditable={editable}
          sectionNavigation={sectionNavigation}
          placeholder={editable ? (content.placeholder ?? "Write…") : undefined}
          onActiveSectionChange={onActiveSectionChange}
          onChange={editable ? onChange : undefined}
          onSourceSelection={props.onSourceSelection}
        />
      </div>
      {errorNotice}
    </div>
  );
};
