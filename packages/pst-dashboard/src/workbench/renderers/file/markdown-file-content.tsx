import { Flex } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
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
      <Flex ref={rendererRef} direction="column" h="full" minH="0" bg="bg">
        {positionNotice}
        <PublicMarkdownFileEditor
          key={editorKey}
          connect={connectText}
          imageFiles={content.imageFiles}
          focusOnOpen={focusOnOpen}
          open={open}
          placeholder={content.placeholder ?? "Write…"}
          sectionNavigation={sectionNavigation}
          selectionToolbar={props.selectionToolbar}
          onOpenLink={props.onOpenLink}
          onSourceSelection={props.onSourceSelection}
          onActiveSectionChange={onActiveSectionChange}
          errorNotice={errorNotice}
        />
      </Flex>
    );
  }
  if (editable && connectDocument && content.documentSource) {
    return (
      <Flex ref={rendererRef} direction="column" h="full" minH="0" bg="bg">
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
          onOpenLink={props.onOpenLink}
          onSourceSelection={props.onSourceSelection}
          onActiveSectionChange={onActiveSectionChange}
          errorNotice={errorNotice}
        />
      </Flex>
    );
  }
  return (
    <Flex ref={rendererRef} direction="column" h="full" minH="0" overflow="hidden" bg="bg">
      {positionNotice}
      <ScrollArea flex="1" minH="0">
        <LazyMarkdownEditor
          key={editorKey}
          selectionToolbar={props.selectionToolbar}
          onOpenLink={props.onOpenLink}
          defaultState={content.content ?? ""}
          focusOnOpen={focusOnOpen}
          isEditable={editable}
          sectionNavigation={sectionNavigation}
          placeholder={editable ? (content.placeholder ?? "Write…") : undefined}
          onActiveSectionChange={onActiveSectionChange}
          onChange={editable ? onChange : undefined}
          onSourceSelection={props.onSourceSelection}
        />
      </ScrollArea>
      {errorNotice}
    </Flex>
  );
};
