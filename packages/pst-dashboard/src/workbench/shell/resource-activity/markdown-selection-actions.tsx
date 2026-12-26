import { IconButton } from "@chakra-ui/react";
import { editorSlots } from "@pstdio/sdk/extensions";
import {
  AlertMessage,
  ScopedPopover as Popover,
  Portal,
  ReferenceSearchContext,
  resolveIconComponent,
  Tooltip,
} from "@pstdio/ui";
import { useMarkdownEditor } from "@pstdio/ui/rich-text";
import { CircleHelp, MessageSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { editorSelectionMenuPath } from "../../model";
import { viewActions } from "../../renderers/view-actions";
import { resolveMenuEntries } from "../menus/menu-entries";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import type { useMarkdownActivity } from "./markdown-activity";
import { MarkdownCommentComposer, type PassageCommentDraft } from "./markdown-comment-composer";

export const ResourceMarkdownSelectionActions = (props: {
  workbench: WorkbenchCore;
  placement?: WorkbenchPanelInstance;
  documentPath?: string;
  activity: ReturnType<typeof useMarkdownActivity>;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, placement, documentPath, activity } = props;
  const editor = useMarkdownEditor();
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  useWorkbenchStore(workbench.layout.menuStore, (state) => state.itemsByPath);
  const [draft, setDraft] = useState<PassageCommentDraft>();
  const [actionError, setActionError] = useState<{ message: string; rect: DOMRect }>();
  const returnFocus = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => activity?.registerReveal(editor.reveal), [activity?.registerReveal, editor.reveal]);
  useWorkbenchStore(workbench.views.store, (state) => state.views);
  const actions = resolveMenuEntries({
    workbench,
    menuPath: editorSelectionMenuPath,
    items: [...viewActions(workbench, { selection: true }), ...workbench.layout.listMenuItems(editorSelectionMenuPath)],
    context: { resource: placement?.resource, placement: placement?.placementIdentity },
  });
  const close = () => {
    activity?.references?.prune("");
    setDraft(undefined);
    editor.clearHighlight();
  };
  const restoreEditorFocus = () => {
    if (!returnFocus.current) return;
    returnFocus.current = false;
    editor.focus();
  };
  return (
    <>
      {actions.map((action) => (
        <Tooltip key={action.id} content={action.disabledReason ?? action.label}>
          <IconButton
            size="xs"
            variant="ghost"
            aria-label={action.label}
            disabled={action.disabled || !action.run}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const selection = editor.captureSelection();
              if (!selection) return;
              const { text, start, end } = selection;
              const captured = resolveMenuEntries({
                workbench,
                menuPath: editorSelectionMenuPath,
                items: [
                  ...viewActions(workbench, { selection: true }),
                  ...workbench.layout.listMenuItems(editorSelectionMenuPath),
                ],
                onRequestParams: ({ request }) => workbench.commandPalette.requestParams(request),
                context: {
                  resource: placement?.resource,
                  placement: placement?.placementIdentity,
                  slot: {
                    id: editorSlots.selection.id,
                    kind: "menu",
                    context: { selection: { text, start, end, ...(documentPath && { documentPath }) } },
                  },
                },
              }).find((entry) => entry.id === action.id);
              setActionError(undefined);
              void captured?.run?.().catch((error) =>
                setActionError({
                  message: error instanceof Error ? error.message : String(error),
                  rect: selection.rect,
                }),
              );
            }}
          >
            {action.icon && resolveIconComponent(action.icon) ? <WorkbenchIcon name={action.icon} /> : <CircleHelp />}
          </IconButton>
        </Tooltip>
      ))}
      {activity && (
        <Popover.Root
          open={Boolean(draft)}
          onEscapeKeyDown={() => {
            returnFocus.current = true;
          }}
          onOpenChange={({ open }) => {
            if (!open) return close();
            const selection = editor.captureSelection();
            if (!selection?.anchor) return;
            editor.reveal(selection.anchor);
            setDraft({ selection: editor.captureSelection() ?? selection, body: "", key: crypto.randomUUID() });
          }}
          onExitComplete={restoreEditorFocus}
          initialFocusEl={() => content.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
          positioning={{
            placement: "bottom-start",
            strategy: "fixed",
            getAnchorRect: () => draft?.selection.rect ?? null,
          }}
        >
          <Tooltip content={translate("comment")}>
            <Popover.Trigger asChild>
              <IconButton
                size="xs"
                variant="ghost"
                aria-label={translate("comment")}
                onMouseDown={(event) => event.preventDefault()}
              >
                <MessageSquare />
              </IconButton>
            </Popover.Trigger>
          </Tooltip>
          <Portal>
            <Popover.Positioner>
              <Popover.Content
                ref={content}
                aria-label={translate("commentOnSelection")}
                w="popover-panel"
                maxW="full"
                p="0"
                borderWidth="0"
              >
                {draft && (
                  <ReferenceSearchContext.Provider value={activity.references}>
                    <MarkdownCommentComposer
                      draft={draft}
                      onChange={(next) => {
                        activity.references?.prune(next.body);
                        setDraft(next);
                      }}
                      onPosted={() => close()}
                      publish={activity.publish}
                    />
                  </ReferenceSearchContext.Provider>
                )}
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      )}
      {actionError && (
        <Popover.Root
          open
          onExitComplete={restoreEditorFocus}
          positioning={{ placement: "bottom-start", strategy: "fixed", getAnchorRect: () => actionError.rect }}
          onOpenChange={({ open }) => {
            if (!open) setActionError(undefined);
          }}
        >
          <Portal>
            <Popover.Positioner>
              <Popover.Content>
                <AlertMessage status="error" title={translate("openActionFailed")}>
                  {actionError.message}
                </AlertMessage>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      )}
    </>
  );
};
