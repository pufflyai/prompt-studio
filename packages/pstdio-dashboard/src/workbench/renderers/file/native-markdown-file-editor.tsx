import { Flex } from "@chakra-ui/react";
import { LazyMarkdownEditor, preloadMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import type { MarkdownEditorProps } from "@pstdio/ui/rich-text";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  NativeDocumentSession,
  NativeDocumentSessionSnapshot,
} from "../../model/native-documents/native-document-session";
import type { WorkbenchPresence } from "../../model/presence/workbench-presence";
import { participantColor } from "../../shell/shared/participant-color";
import { FileRendererErrorNotice } from "./file-renderer-error-notice";
import { FileRendererLoading } from "./file-renderer-loading";

interface NativeMarkdownFileEditorProps {
  connect: () => NativeDocumentSession;
  presence: WorkbenchPresence;
  open: boolean;
  focusOnOpen?: MarkdownEditorProps["focusOnOpen"];
  placeholder?: string;
  sectionNavigation?: MarkdownEditorProps["sectionNavigation"];
  selectionToolbar?: MarkdownEditorProps["selectionToolbar"];
  onOpenLink?: MarkdownEditorProps["onOpenLink"];
  onSourceSelection?: MarkdownEditorProps["onSourceSelection"];
  onActiveSectionChange?: MarkdownEditorProps["onActiveSectionChange"];
  errorNotice?: ReactNode;
}
const empty: NativeDocumentSessionSnapshot = { document: null, pending: false, connected: false, participants: [] };
const subscribeEmpty = () => () => {};
const getEmpty = () => empty;
const decode = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

export const NativeMarkdownFileEditor = (props: NativeMarkdownFileEditorProps) => {
  const { connect, focusOnOpen, presence, open, placeholder, sectionNavigation, onActiveSectionChange, errorNotice } =
    props;
  const connectRef = useRef(connect);
  connectRef.current = connect;
  const openRef = useRef(open);
  openRef.current = open;
  const [session, setSession] = useState<NativeDocumentSession | null>(null);
  const state = useSyncExternalStore(session?.subscribe ?? subscribeEmpty, session?.getSnapshot ?? getEmpty, getEmpty);
  useEffect(() => {
    if (open) void preloadMarkdownEditor().catch(() => {});
  }, [open]);
  useEffect(() => {
    const next = connectRef.current();
    next.setOpen(openRef.current);
    setSession(next);
    void next.start().catch(() => {});
    return () => {
      void next.close().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    session.setOpen(open);
    if (!open) return;
    const registration = presence.register({
      getParticipants: () =>
        session.getSnapshot().participants.map((person) => ({ id: person.deviceId, label: person.label })),
      subscribe: session.subscribe,
    });
    return () => registration.dispose();
  }, [session, presence, open]);
  const participants = state.participants.map((participant) => {
    const id = `${participant.deviceId}:${participant.participantId}`;
    return {
      id,
      label: participant.label,
      color: participantColor(participant.deviceId),
      selection: participant.selection
        ? { anchor: decode(participant.selection.anchor), focus: decode(participant.selection.head) }
        : null,
    };
  });
  return (
    <Flex direction="column" h="full" minH="0" bg="bg">
      <Flex flex="1" minH="0">
        {state.document ? (
          <LazyMarkdownEditor
            key={state.document.guid}
            collaboration={{
              document: state.document,
              participants,
              onSelectionChange: (selection) => {
                void session?.setSelection(selection).catch(() => {});
              },
            }}
            defaultState=""
            focusOnOpen={focusOnOpen}
            placeholder={placeholder}
            sectionNavigation={sectionNavigation}
            selectionToolbar={props.selectionToolbar}
            onOpenLink={props.onOpenLink}
            onSourceSelection={props.onSourceSelection}
            onActiveSectionChange={onActiveSectionChange}
            isEditable
          />
        ) : (
          <FileRendererLoading />
        )}
      </Flex>
      {errorNotice}
      {state.error && (
        <FileRendererErrorNotice
          message={state.error}
          onRetry={() => {
            void session?.retry().catch(() => {});
          }}
        />
      )}
    </Flex>
  );
};
