import { Flex, Text } from "@chakra-ui/react";
import { LazyMarkdownEditor, preloadMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import type { MarkdownEditorProps } from "@pstdio/ui/rich-text";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { NativeTextPresentation } from "../../model/registries/renderers/file-renderer-registry";
import { participantColor } from "../../shell/shared/participant-color";
import { FileRendererErrorNotice } from "./file-renderer-error-notice";
import { FileRendererLoading } from "./file-renderer-loading";
import { usePublicTextPresentation } from "./use-public-text-presentation";

interface PublicMarkdownFileEditorProps {
  connect: () => NativeTextPresentation;
  open: boolean;
  imageFiles?: MarkdownEditorProps["imageFiles"];
  focusOnOpen?: MarkdownEditorProps["focusOnOpen"];
  placeholder?: string;
  sectionNavigation?: MarkdownEditorProps["sectionNavigation"];
  selectionToolbar?: MarkdownEditorProps["selectionToolbar"];
  onOpenLink?: MarkdownEditorProps["onOpenLink"];
  onSourceSelection?: MarkdownEditorProps["onSourceSelection"];
  onActiveSectionChange?: MarkdownEditorProps["onActiveSectionChange"];
  errorNotice?: ReactNode;
}
const subscribeEmpty = () => () => {};
const empty = () => undefined;

export const PublicMarkdownFileEditor = (props: PublicMarkdownFileEditorProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { connect, focusOnOpen, open, placeholder, sectionNavigation, onActiveSectionChange, errorNotice } = props;
  // File refreshes can replace content while retaining the same open editor.
  const [imageFiles] = useState(() => props.imageFiles);
  const { session, openingError, presentation, retry } = usePublicTextPresentation(connect, open);
  const state = useSyncExternalStore(session?.subscribe ?? subscribeEmpty, session?.getSnapshot ?? empty, empty);
  useEffect(() => {
    if (open) void preloadMarkdownEditor().catch(() => {});
  }, [open]);
  const error = openingError ?? (state?.error?.code === "session_closed" ? undefined : state?.error?.message);
  const participants =
    open && session && presentation.owns(session) && !state?.closing && !openingError
      ? state?.participants.map((person) => ({
          id: person.id,
          label: person.label,
          color: participantColor(person.id),
          selection: person.selection ? { anchor: person.selection.anchor, focus: person.selection.head } : null,
        }))
      : [];
  return (
    <Flex direction="column" h="full" minH="0" bg="bg">
      <Flex flex="1" minH="0">
        {session && state ? (
          <LazyMarkdownEditor
            collaboration={{
              session,
              participants,
              onSelectionChange: (selection) =>
                session.setSelection(selection ? { anchor: selection.anchor, head: selection.focus } : null),
            }}
            defaultState=""
            imageFiles={imageFiles}
            focusOnOpen={focusOnOpen}
            placeholder={placeholder}
            sectionNavigation={sectionNavigation}
            selectionToolbar={props.selectionToolbar}
            onOpenLink={props.onOpenLink}
            onSourceSelection={props.onSourceSelection}
            onActiveSectionChange={onActiveSectionChange}
            // The inert panel blocks input while hidden. Keep previously typed edits writable until drained.
            isEditable={
              presentation.owns(session) && state.editable && !state.closing && state.error?.code !== "session_closed"
            }
          />
        ) : (
          !error && <FileRendererLoading />
        )}
      </Flex>
      {errorNotice}
      {error && (
        <FileRendererErrorNotice
          message={error}
          onRetry={() => {
            void retry();
          }}
        />
      )}
      {state && !state.editable && !error && (
        <Flex flex="none" layerStyle="documentNotice">
          <Text color="fg.muted" textStyle="label/S/regular">
            {translate("documentReadOnly")}
          </Text>
        </Flex>
      )}
    </Flex>
  );
};
