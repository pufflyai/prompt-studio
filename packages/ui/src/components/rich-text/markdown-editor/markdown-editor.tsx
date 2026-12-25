import { $markdownBadges, $restoreMarkdownReferences } from "../shared/reference-badges";
import { ReferenceSearchContext } from "../shared/reference-context";
import { ReferenceMenuPlugin } from "../shared/reference-menu-plugin";
import "../theme/rich-text-theme.css";

import { Box, Flex } from "@chakra-ui/react";
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { TabIndentationPlugin } from "@lexical/react/LexicalTabIndentationPlugin";
import { $addUpdateTag, $getRoot } from "lexical";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { ContentEditable } from "../shared/components/content-editable";
import { editorNodes, editorTheme, editorTransformers } from "../shared/editor-config";
import { type MarkdownDocumentBinding, MarkdownDocumentContext } from "../shared/markdown-document-context";
import type { MarkdownImageFiles } from "../shared/markdown-image-files";
import { type MarkdownLinkOpener, MarkdownLinkOpenerContext } from "../shared/markdown-link-opener-context";
import { createMarkdownSourceDocument } from "../shared/markdown-source-document";
import type { MarkdownUrlResolver } from "../shared/markdown-url";
import { MarkdownUrlProvider } from "../shared/markdown-url-context";
import { CodeBlockActionsPlugin } from "../shared/plugins/CodePlugin/CodeBlockActionsPlugin";
import { ImportCodeBlocksPlugin } from "../shared/plugins/CodePlugin/CodeBlockPlugin";
import { CodeHighlightingPlugin } from "../shared/plugins/CodePlugin/CodeHighlightingPlugin";
import { EquationPlugin } from "../shared/plugins/EquationPlugin/EquationPlugin";
import { FloatingTextFormatToolbarPlugin } from "../shared/plugins/FloatingTextFormatToolbarPlugin";
import { LinkEditorPlugin, LinkPlugin } from "../shared/plugins/LinkEditorPlugin";
import { ListMarkerWidthPlugin } from "../shared/plugins/list-marker-width-plugin";
import ToggleEditablePlugin from "../shared/plugins/ToggleEditablePlugin";
import { TreeViewPlugin } from "../shared/plugins/TreeViewPlugin/TreeViewPlugin";
import { joinFrontmatter, splitFrontmatter } from "../utils/markdown";
import { MarkdownEditorProvider } from "./markdown-editor-context";
import { MarkdownSectionNavigationPlugin } from "./plugins/MarkdownSectionNavigationPlugin";
import { MarkdownSlashCommandPlugin } from "./plugins/MarkdownSlashCommandPlugin";
import { MarkdownChecklistPlugin } from "./plugins/markdown-checklist-plugin";
import { type MarkdownCollaboration, MarkdownCollaborationPlugin } from "./plugins/markdown-collaboration-plugin";
import { MarkdownEnterPlugin } from "./plugins/markdown-enter-plugin";
import { MarkdownFindPlugin } from "./plugins/markdown-find-plugin";
import { MarkdownFocusOnOpenPlugin } from "./plugins/markdown-focus-on-open-plugin";
import { MarkdownHistoryPlugin } from "./plugins/markdown-history-plugin";
import { MarkdownPresencePlugin } from "./plugins/markdown-presence-plugin";
import type { MarkdownSectionNavigation } from "./plugins/markdown-section-navigation";
import {
  type MarkdownSourceSelection,
  MarkdownSourceSelectionPlugin,
} from "./plugins/markdown-source-selection-plugin";
import { MarkdownTripleClickPlugin } from "./plugins/markdown-triple-click-plugin";

const INITIAL_IMPORT_TAG = "markdown-initial-import";

export interface MarkdownEditorProps {
  ariaLabel?: string;
  autoFocus?: boolean;
  /** Decide whether to take focus when the document first becomes editable. */
  focusOnOpen?: (root: HTMLElement) => boolean;
  debug?: boolean;
  defaultState: string;
  fullWidth?: boolean;
  isEditable?: boolean;
  padding?: string;
  placeholder?: string;
  scrollable?: boolean;
  sectionNavigation?: MarkdownSectionNavigation;
  resolveMarkdownUrl?: MarkdownUrlResolver;
  /** Opens activated links in the host, such as pages of the app. Unclaimed links open in a new browser tab. */
  onOpenLink?: MarkdownLinkOpener;
  /** Storage for image files added to the document. */
  imageFiles?: MarkdownImageFiles;
  onActiveSectionChange?: (sectionId: string | null) => void;
  onChange?: (value: string) => void;
  /** When set, Enter submits the current Markdown and Shift+Enter starts a new line or list item. */
  onSubmit?: (markdown: string) => void;
  collaboration?: MarkdownCollaboration;
  /** Additional Lexical plugins, scoped to this editor instance. */
  plugins?: ReactNode;
  /** Actions appended to the floating text selection toolbar. */
  selectionToolbar?: ReactNode;
  onSourceSelection?: (selection: MarkdownSourceSelection | null) => void;
}

const MarkdownIntentPlugins = (props: {
  source: ReturnType<typeof createMarkdownSourceDocument>;
  frontmatter: string;
  onSelection?: MarkdownEditorProps["onSourceSelection"];
}) => {
  const { source, frontmatter, onSelection } = props;
  return (
    <>
      <MarkdownFindPlugin />
      {onSelection ? (
        <MarkdownSourceSelectionPlugin source={source} frontmatter={frontmatter} onSelection={onSelection} />
      ) : null}
    </>
  );
};

// Starts where typed text starts: full-width editors do not cap or center it.
const MarkdownPlaceholder = (props: { text: string; padding?: string; fullWidth: boolean }) => (
  <Flex
    position="absolute"
    layerStyle="markdownEditorInset"
    padding={props.padding}
    top="0"
    left="0"
    right="0"
    pointerEvents="none"
    userSelect="none"
    justifyContent="center"
  >
    <Box
      width="100%"
      maxWidth={props.fullWidth ? "100%" : "document-content"}
      color="fg.muted"
      textStyle="document/body"
    >
      {props.text}
    </Box>
  </Flex>
);

const MarkdownFloatingPlugins = (props: { editable: boolean; anchor: HTMLElement | null; actions?: ReactNode }) => {
  const { editable, anchor, actions } = props;
  if (!anchor || (!editable && !actions)) return null;
  return (
    <>
      <FloatingTextFormatToolbarPlugin anchorElem={anchor}>{actions}</FloatingTextFormatToolbarPlugin>
      {editable ? <LinkEditorPlugin anchorElem={anchor} /> : null}
    </>
  );
};

export function MarkdownEditor(props: MarkdownEditorProps) {
  const {
    ariaLabel,
    autoFocus = false,
    focusOnOpen,
    debug = false,
    defaultState = "",
    fullWidth = false,
    isEditable = false,
    padding,
    placeholder,
    scrollable = true,
    sectionNavigation,
    resolveMarkdownUrl,
    onOpenLink,
    imageFiles,
    onActiveSectionChange,
    onChange,
    onSubmit,
    collaboration,
    plugins,
    selectionToolbar,
    onSourceSelection,
  } = props;
  const sharedText = collaboration?.session?.getSnapshot().text ?? collaboration?.document?.getText("content");
  const { frontmatter, body } = splitFrontmatter(sharedText?.toString() ?? defaultState);
  const [finishing, setFinishing] = useState(false);
  const editable = isEditable && !finishing;
  const shouldTrackChanges = !collaboration && isEditable && Boolean(onChange);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const collaborationRef = useRef<MarkdownDocumentBinding | null>(null);
  const sourceDocumentRef = useRef<ReturnType<typeof createMarkdownSourceDocument> | null>(null);
  sourceDocumentRef.current ??= createMarkdownSourceDocument(body, resolveMarkdownUrl);
  const sourceDocument = sourceDocumentRef.current;
  const references = useContext(ReferenceSearchContext);
  const readDraft = () => joinFrontmatter(frontmatter, sourceDocument.exportFromLexical($getRoot()));
  const [floatingToolbarAnchorElem, setFloatingToolbarAnchorElem] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setFloatingToolbarAnchorElem(editorContainerRef.current);
  }, []);

  const initialConfig = {
    namespace: "MARKDOWN_EDITOR",
    nodes: editorNodes,
    editorState: () => {
      // Tag the mount-time import so change tracking can tell it apart from a
      // real edit. Lexical also tags it history-merge, but slash commands reuse
      // that tag for their inserts, so ignoring history-merge would swallow them.
      $addUpdateTag(INITIAL_IMPORT_TAG);
      sourceDocument.importToLexical();
      if (references?.picks) $restoreMarkdownReferences(references.picks, defaultState);
    },
    onError: (error: Error) => console.error(error),
    editable: isEditable,
    theme: editorTheme,
  };

  return (
    <Flex
      ref={editorContainerRef}
      data-markdown-editor=""
      className="rich-text"
      justifyContent="space-between"
      width="100%"
      maxWidth="100%"
      height={scrollable ? "100%" : "auto"}
      position="relative"
      direction="column"
      overflow="visible"
    >
      <MarkdownUrlProvider resolver={resolveMarkdownUrl}>
        <MarkdownLinkOpenerContext.Provider value={onOpenLink}>
          <MarkdownDocumentContext.Provider value={collaboration ? collaborationRef : null}>
            <LexicalComposer initialConfig={initialConfig}>
              <MarkdownEditorProvider
                source={sourceDocument}
                frontmatter={frontmatter}
                bindingRef={collaborationRef}
                imageFiles={imageFiles}
              >
                {plugins}
                {isEditable ? <MarkdownSlashCommandPlugin /> : null}
                {sectionNavigation ? (
                  <MarkdownSectionNavigationPlugin
                    anchors={sectionNavigation.anchors}
                    targetId={sectionNavigation.targetId}
                    onActiveSectionChange={onActiveSectionChange}
                  />
                ) : null}
                {autoFocus ? <AutoFocusPlugin /> : null}
                {!autoFocus && focusOnOpen ? <MarkdownFocusOnOpenPlugin shouldFocus={focusOnOpen} /> : null}
                {!collaboration && <MarkdownHistoryPlugin />}
                <LinkPlugin />
                <ListPlugin />
                <ReferenceMenuPlugin readDraft={readDraft} />
                <ListMarkerWidthPlugin />
                {isEditable ? <TabIndentationPlugin maxIndent={7} /> : null}
                <MarkdownChecklistPlugin />
                {isEditable ? <MarkdownEnterPlugin onSubmit={onSubmit} exportMarkdown={readDraft} /> : null}
                <MarkdownTripleClickPlugin />
                {isEditable ? <MarkdownShortcutPlugin transformers={editorTransformers} /> : null}
                <CodeHighlightingPlugin />
                <ImportCodeBlocksPlugin />
                <CodeBlockActionsPlugin anchorElem={floatingToolbarAnchorElem} />
                <EquationPlugin />
                <MarkdownIntentPlugins
                  source={sourceDocument}
                  frontmatter={frontmatter}
                  onSelection={onSourceSelection}
                />
                <RichTextPlugin
                  contentEditable={
                    <ContentEditable
                      ariaLabel={ariaLabel}
                      tabIndex={0}
                      fullWidth={fullWidth}
                      padding={padding}
                      layerStyle="markdownEditorInset"
                      scrollable={scrollable}
                    />
                  }
                  placeholder={
                    placeholder ? (
                      <MarkdownPlaceholder text={placeholder} padding={padding} fullWidth={fullWidth} />
                    ) : null
                  }
                  ErrorBoundary={LexicalErrorBoundary}
                />
                <MarkdownFloatingPlugins
                  editable={isEditable}
                  anchor={floatingToolbarAnchorElem}
                  actions={selectionToolbar}
                />
                {shouldTrackChanges ? (
                  <OnChangePlugin
                    ignoreSelectionChange
                    ignoreHistoryMergeTagChange={false}
                    onChange={(editorState, _editor, tags) => {
                      // Reporting the mount-time import as a change makes every mount
                      // look like an edit and schedules a save of content the user
                      // never touched.
                      if (tags.has(INITIAL_IMPORT_TAG)) return;
                      editorState.read(() => {
                        const markdown = readDraft();
                        references?.syncBadges?.(markdown, $markdownBadges(markdown));
                        onChange?.(markdown);
                      });
                    }}
                  />
                ) : null}
                <ToggleEditablePlugin isEditable={editable} />
                {collaboration && (
                  <MarkdownPresencePlugin
                    collaboration={collaboration}
                    source={sourceDocument}
                    bindingRef={collaborationRef}
                    containerRef={editorContainerRef}
                  />
                )}
                {debug && <TreeViewPlugin />}
                {collaboration && (
                  <MarkdownCollaborationPlugin
                    collaboration={collaboration}
                    source={sourceDocument}
                    editable={isEditable}
                    onChange={onChange}
                    bindingRef={collaborationRef}
                    onFinishingChange={setFinishing}
                  />
                )}
              </MarkdownEditorProvider>
            </LexicalComposer>
          </MarkdownDocumentContext.Provider>
        </MarkdownLinkOpenerContext.Provider>
      </MarkdownUrlProvider>
    </Flex>
  );
}
