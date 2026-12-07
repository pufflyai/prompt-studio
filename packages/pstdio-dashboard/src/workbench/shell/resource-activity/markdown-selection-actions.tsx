import { editorSlots } from "@pstdio/sdk/extensions";
import { AlertMessage, resolveIconComponent, Tooltip, useScopedPopover, useUiScope } from "@pstdio/ui";
import { useMarkdownEditor } from "@pstdio/ui/rich-text";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { CircleHelp, MessageSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WorkbenchCore, WorkbenchPanelInstance } from "../../model";
import { editorSelectionMenuPath } from "../../model";
import { resolveMenuEntries } from "../menus/menu-entries";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import type { useMarkdownActivity } from "./markdown-activity";
import { MarkdownCommentComposer, type PassageCommentDraft } from "./markdown-comment-composer";
import "./activity-compose-popover.css";

export const ResourceMarkdownSelectionActions = (props: {
  workbench: WorkbenchCore;
  placement?: WorkbenchPanelInstance;
  documentPath?: string;
  activity: ReturnType<typeof useMarkdownActivity>;
}) => {
  const { workbench, placement, documentPath, activity } = props;
  const editor = useMarkdownEditor();
  useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  useWorkbenchStore(workbench.context.store, (state) => state.values);
  useWorkbenchStore(workbench.layout.menuStore, (state) => state.itemsByPath);
  const [publishing, setPublishing] = useState(false);
  const [draft, setDraft] = useState<PassageCommentDraft>();
  const [actionError, setActionError] = useState<{ message: string; rect: DOMRect }>();
  const returnFocus = useRef(false);
  const { popover, contentRef } = useScopedPopover();
  const active = useUiScope()?.active ?? true;
  useEffect(() => activity?.registerReveal(editor.reveal), [activity?.registerReveal, editor.reveal]);
  const actions = resolveMenuEntries({
    workbench,
    menuPath: editorSelectionMenuPath,
    context: { resource: placement?.resource, placement: placement?.placementIdentity },
  });
  const close = () => {
    popover.onOpenChange(false);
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
          <SdkButton
            data-size="xs"
            data-variant="ghost"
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
          </SdkButton>
        </Tooltip>
      ))}
      {activity && (
        <Popover
          {...popover}
          dismissible={!publishing}
          onOpenChange={(open, details) => {
            if (publishing) {
              details.cancel();
              return;
            }
            if (!open) {
              if (details.reason === "escape-key") returnFocus.current = true;
              close();
              return;
            }
            const selection = editor.captureSelection();
            if (!selection?.anchor) {
              details.cancel();
              return;
            }
            editor.reveal(selection.anchor);
            setDraft({ selection: editor.captureSelection() ?? selection, body: "", key: crypto.randomUUID() });
            popover.onOpenChange(true);
          }}
          onOpenChangeComplete={(open) => {
            if (!open) restoreEditorFocus();
          }}
        >
          <Tooltip content="Comment" disabled={popover.open}>
            <PopoverTrigger
              render={
                <SdkButton
                  data-size="xs"
                  data-variant="ghost"
                  aria-label="Comment"
                  disabled={publishing}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  <MessageSquare />
                </SdkButton>
              }
            />
          </Tooltip>
          <PopoverContent
            ref={contentRef}
            aria-label="Comment on selection"
            className="workbench-activity-compose-popover"
            side="bottom"
            align="start"
            anchor={draft?.selection.rect}
            initialFocus={() => contentRef.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
          >
            {draft && (
              <MarkdownCommentComposer
                draft={draft}
                busy={publishing}
                onBusyChange={setPublishing}
                onChange={setDraft}
                onPosted={close}
                publish={activity.publish}
              />
            )}
          </PopoverContent>
        </Popover>
      )}
      {actionError && (
        <Popover
          container={popover.container}
          open={active}
          onOpenChange={(open) => {
            if (active && !open) setActionError(undefined);
          }}
        >
          <PopoverContent side="bottom" align="start" anchor={actionError.rect} aria-label="Selection action error">
            <AlertMessage status="error" title="Could not open action">
              {actionError.message}
            </AlertMessage>
          </PopoverContent>
        </Popover>
      )}
    </>
  );
};
