import { Flex, Text } from "@chakra-ui/react";
import { MarkNode } from "@lexical/mark";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { $getRoot } from "lexical";
import type { ReactElement } from "react";
import { type ForwardRefRenderFunction, forwardRef, useContext, useRef } from "react";
import { ContentEditable } from "../shared/components/content-editable";
import ToggleEditablePlugin from "../shared/plugins/ToggleEditablePlugin";
import { TreeViewPlugin } from "../shared/plugins/TreeViewPlugin/TreeViewPlugin";
import { $promptBadges } from "../shared/reference-badges";
import { type ReferencePick, ReferenceSearchContext } from "../shared/reference-context";
import { ReferenceMenuPlugin } from "../shared/reference-menu-plugin";
import { ResourceReferenceNode } from "../shared/resource-reference-node";
import { CommentPlugin } from "./plugins/CommentPlugin/CommentPlugin";
import { CommentNode } from "./plugins/CommentPlugin/nodes/CommentNode/CommentNode";
import { CommandMenuPlugin, type PromptCommand } from "./plugins/command-menu-plugin";
import { FocusRequestPlugin } from "./plugins/focus-request-plugin";
import { ImperativeAPIPlugin, type PromptEditorRef, RESTORE_REFERENCES_TAG } from "./plugins/ImperativeAPIPlugin";
import { KeyboardShortcutPlugin } from "./plugins/KeyboardShortcutPlugin";
import { PreserveSelectionPlugin, type PromptSelectionSnapshot } from "./plugins/preserve-selection-plugin";
import { SkillCommandsContext } from "./skill-badge";
import { SkillNode } from "./skill-node";
import theme from "./theme/prompt-input-theme";
import { $getTextContent, getTextFromSerializedEditorState } from "./utils";

export interface PromptEditorProps {
  defaultState: string;
  initialSelection?: PromptSelectionSnapshot;
  onSelectionChange?: (selection: PromptSelectionSnapshot) => void;
  debug?: boolean;
  isEditable?: boolean;
  /**
   * Focus the editor as soon as it is editable, then call `onFocusRequestComplete`. The caller clears the
   * request there. Focus stays in a field, embedded view, menu or navigation row chosen while the editor was locked.
   */
  focusRequested?: boolean;
  onFocusRequestComplete?: () => void;
  ariaDescription?: string;
  placeholder?: ReactElement | ((isEditable: boolean) => ReactElement | null);
  onChange?: (text: string, state: object) => void;
  onError?: (error: Error) => void;
  onSubmit?: () => void;
  onSubmitNow?: () => void;
  onRecallPrevious?: () => boolean;
  onRecallNext?: () => boolean;
  /** Runs for Space. Return false to type a space. */
  onAcceptSuggestion?: () => boolean;
  /** Native command suggestions shown in the slash popover. Selection inserts plain text. */
  commands?: PromptCommand[];
}

const nodes = [CommentNode, MarkNode, SkillNode, ResourceReferenceNode];

export const BasePromptEditor: ForwardRefRenderFunction<PromptEditorRef, PromptEditorProps> = (props, ref) => {
  const { initialSelection, onSelectionChange, defaultState, debug = false, isEditable = true, placeholder } = props;
  const { focusRequested = false, onFocusRequestComplete } = props;
  const { onChange, onError = () => {}, onSubmit, onRecallPrevious, onRecallNext, commands = [] } = props;

  const references = useContext(ReferenceSearchContext);
  const initialConfig = {
    namespace: "PROMPT_EDITOR",
    nodes,
    editorState: defaultState,
    editable: isEditable,
    onError,
    theme,
  };

  const previousPicks = useRef<ReferencePick[]>([]);
  const previousTextRef = useRef<string>(getTextFromSerializedEditorState(defaultState));
  const placeholderNode: ReactElement | ((isEditable: boolean) => ReactElement | null) = placeholder ?? (
    <Text
      // Match the editor's text so typing replaces the placeholder in place.
      textStyle="document/body"
      color="fg.subtle"
      pointerEvents="none"
      position="absolute"
      top="0"
    >
      Type your message here.
    </Text>
  );

  return (
    <Flex direction="column" justifyContent="space-between" width="100%" position="relative">
      <LexicalComposer initialConfig={initialConfig}>
        <HistoryPlugin />
        <SkillCommandsContext.Provider value={commands}>
          <RichTextPlugin
            contentEditable={<ContentEditable fullWidth ariaDescription={props.ariaDescription} />}
            placeholder={placeholderNode}
            ErrorBoundary={LexicalErrorBoundary}
          />
        </SkillCommandsContext.Provider>
        <OnChangePlugin
          ignoreSelectionChange
          ignoreHistoryMergeTagChange={false}
          onChange={(editorState, _editor, tags) => {
            editorState.read(() => {
              // handle comment blocks properly
              const root = $getRoot();
              const rawText = $getTextContent(root);

              // A pre-submit remount clears the editor before the host reads its picks.
              const badges = references ? $promptBadges() : [];
              // Restoring the saved buttons must not count as typing. A late
              // delivery can still remove a returned, otherwise untouched draft.
              if (tags.has(RESTORE_REFERENCES_TAG)) {
                previousTextRef.current = rawText;
                previousPicks.current = badges;
                return;
              }
              if (rawText) references?.syncBadges?.(rawText, badges);
              // Two recalled messages can have the same aliases but different targets.
              const prior = previousPicks.current;
              const changedPicks =
                badges.length !== prior.length ||
                badges.some((badge, i) => badge.target !== prior[i]?.target || badge.offset !== prior[i]?.offset);
              previousPicks.current = badges;
              if (rawText !== previousTextRef.current || changedPicks) {
                previousTextRef.current = rawText;
                onChange?.(rawText, editorState.toJSON());
              }
            });
          }}
        />
        <ImperativeAPIPlugin editorRef={ref} />
        <ToggleEditablePlugin isEditable={isEditable} />
        <PreserveSelectionPlugin
          isEditable={isEditable}
          initialSelection={initialSelection}
          onSelectionChange={onSelectionChange}
        />
        {/* After selection preservation, so the restore listener exists before this plugin focuses. */}
        <FocusRequestPlugin requested={focusRequested} isEditable={isEditable} onComplete={onFocusRequestComplete} />
        <CommentPlugin />
        <ReferenceMenuPlugin />
        <KeyboardShortcutPlugin
          onSubmit={onSubmit}
          onSubmitNow={props.onSubmitNow}
          onRecallPrevious={onRecallPrevious}
          onRecallNext={onRecallNext}
          onAcceptSuggestion={props.onAcceptSuggestion}
        />
        <CommandMenuPlugin key={commands.map((command) => command.name).join("\n")} commands={commands} />
        {debug ? <TreeViewPlugin /> : ""}
      </LexicalComposer>
    </Flex>
  );
};

export const PromptEditor = forwardRef(BasePromptEditor);

export type { PromptCommand } from "./plugins/command-menu-plugin";
export type { PromptEditorRef } from "./plugins/ImperativeAPIPlugin";
