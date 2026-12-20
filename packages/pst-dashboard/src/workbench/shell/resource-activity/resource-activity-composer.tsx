import { HStack, Icon, IconButton, Stack, Text } from "@chakra-ui/react";
import type { PublishResourceActivity, ResourceRef } from "@pstdio/sdk/extensions";
import { Activity, AlertMessage, ScopedPopover as Popover, Portal, ReferenceSearchContext, Tooltip } from "@pstdio/ui";
import { Reply, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useResourceActivityComposer } from "./use-resource-activity-composer";

export const ResourceActivityComposer = (props: {
  controller: ReturnType<typeof useResourceActivityComposer>;
  reply?: boolean;
  autoFocus?: boolean;
  onPosted?(): void;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { controller, reply = false, autoFocus, onPosted } = props;
  const { draft, busy } = controller;
  const [typing] = useState(controller.createTypingSender);
  useEffect(() => typing.stop, [typing]);
  const focused = useRef(false);
  const upload = useRef<HTMLInputElement>(null);
  return (
    <Stack gap="xs">
      <ReferenceSearchContext.Provider value={controller.references}>
        <Activity.Composer
          onFocusCapture={() => {
            focused.current = true;
          }}
          onBlurCapture={() => {
            focused.current = false;
            typing.stop();
          }}
          autoFocus={autoFocus}
          variant="compact"
          value={draft.body}
          placeholder={reply ? translate("leaveReply") : translate("leaveComment")}
          submitLabel={reply ? translate("submitReply") : translate("submitComment")}
          disabled={busy}
          hasAttachments={draft.attachments.length > 0}
          onChange={(body) => {
            if (focused.current && body !== draft.body) typing.input();
            controller.changeDraft({ ...draft, body, key: crypto.randomUUID() });
          }}
          onSubmit={() => {
            if (busy) return;
            typing.stop();
            void controller.publish();
            onPosted?.();
          }}
          onAttach={() => upload.current?.click()}
          attachmentList={
            (controller.uploading || draft.attachments.length > 0) && (
              <Stack gap="xs">
                {controller.uploading && (
                  <Text role="status" color="fg.muted" textStyle="label/S/regular">
                    {translate("uploading")} {controller.uploading}…
                  </Text>
                )}
                {draft.attachments.length > 0 && (
                  <HStack
                    gap="xs"
                    flexWrap="wrap"
                    aria-label={reply ? translate("replyAttachments") : translate("commentAttachments")}
                  >
                    {draft.attachments.map((file) => (
                      <HStack key={file.id} gap="2xs" minW="0" maxW="full">
                        <Text textStyle="label/S/regular" truncate title={file.name}>
                          {file.name}
                        </Text>
                        <IconButton
                          size="2xs"
                          variant="ghost"
                          aria-label={translate("removeNamed", { name: file.name })}
                          disabled={busy}
                          onClick={() =>
                            controller.changeDraft({
                              ...draft,
                              attachments: draft.attachments.filter((item) => item.id !== file.id),
                              key: crypto.randomUUID(),
                            })
                          }
                        >
                          <X />
                        </IconButton>
                      </HStack>
                    ))}
                  </HStack>
                )}
              </Stack>
            )
          }
        />
      </ReferenceSearchContext.Provider>
      {reply && controller.error && (
        <AlertMessage role="alert" status="error" title={translate("saveReplyFailed")} onClose={controller.clearError}>
          {controller.error}
        </AlertMessage>
      )}
      <input
        hidden
        multiple
        type="file"
        disabled={busy}
        ref={upload}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void controller.attach(files);
        }}
      />
    </Stack>
  );
};

// Shown on hover or focus of its comment, and kept visible while a reply is unsent.
const revealWithComment = {
  opacity: 0,
  "article:hover &, article:focus-within &, &[data-state=open], &[data-pending]": { opacity: 1 },
  "@media (hover: none)": { opacity: 1 },
};

/** Opens the thread's reply composer in a popover; the draft survives closing it. */
export const ResourceActivityReplyButton = (props: {
  workbench: WorkbenchCore;
  binding: ResourceActivityBinding;
  resource: ResourceRef;
  replyToId?: string;
  reviewFinding?: PublishResourceActivity["reviewFinding"];
  onPublished(): Promise<unknown>;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, binding, resource, replyToId, reviewFinding, onPublished } = props;
  const composer = useResourceActivityComposer(workbench, binding, resource, {
    replyToId,
    reviewFinding,
    onPublished,
  });
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const pending = Boolean(composer.draft.body || composer.draft.attachments.length || composer.busy || composer.error);
  const replyLabel = reviewFinding ? translate("replyToFinding") : translate("reply");
  const label = pending ? translate("continueReply") : replyLabel;
  return (
    <Popover.Root
      open={open}
      lazyMount
      unmountOnExit
      positioning={{ placement: "bottom-end" }}
      initialFocusEl={() => content.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
      // A reply that is still sending keeps its popover, so its result stays in view.
      // Trigger clicks reach only onOpenChange, so it refuses to close as well.
      onOpenChange={(details) => {
        if (details.open || !composer.busy) setOpen(details.open);
      }}
      onInteractOutside={(event) => {
        if (composer.busy) event.preventDefault();
      }}
      onEscapeKeyDown={(event) => {
        if (composer.busy) event.preventDefault();
      }}
    >
      <Tooltip content={label}>
        <Popover.Trigger asChild>
          <IconButton
            size="2xs"
            variant="ghost"
            aria-label={label}
            data-pending={pending || undefined}
            css={revealWithComment}
          >
            <Icon as={Reply} />
          </IconButton>
        </Popover.Trigger>
      </Tooltip>
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            ref={content}
            aria-label={translate("reply")}
            w="popover-panel"
            maxW="full"
            p="0"
            borderWidth="0"
          >
            <ResourceActivityComposer controller={composer} reply autoFocus onPosted={() => setOpen(false)} />
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
