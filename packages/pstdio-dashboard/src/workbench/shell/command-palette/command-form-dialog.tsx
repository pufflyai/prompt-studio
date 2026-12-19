import { Button, CloseButton, HStack, Stack, Text } from "@chakra-ui/react";
import {
  ActionErrorSlot,
  AlertMessage,
  ScopedDialog as Dialog,
  handleDialogAcceptShortcut,
  ScrollArea,
  UnresolvedSubmission,
  type UnresolvedSubmissionError,
} from "@pstdio/ui";
import { type ReactNode, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { useCommandDialogFocus } from "./command-dialog-focus";
import type { CommandParamsRequest } from "./command-params-dialog";

export const CommandFormDialog = ({
  workbench,
  request,
  fields,
  error,
  clearError,
  unresolved,
  submitting,
  isValid,
  close,
  run,
  titleParam,
}: {
  workbench?: WorkbenchCore;
  request: CommandParamsRequest;
  fields: ReactNode;
  error?: string;
  clearError: () => void;
  unresolved?: UnresolvedSubmissionError;
  submitting: boolean;
  isValid: boolean;
  close: () => void;
  run: () => Promise<void>;
  titleParam?: string;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const contentRef = useRef<HTMLDivElement>(null);
  const finalFocusEl = useCommandDialogFocus(workbench);
  const buttons = (
    <>
      {unresolved ? <UnresolvedSubmission submission={unresolved} onClose={close} onDiscard={close} /> : null}
      {error ? (
        <ActionErrorSlot edge="above">
          <AlertMessage compact status="error" title={error} onClose={clearError} />
        </ActionErrorSlot>
      ) : null}
      <HStack gap="2">
        <Button size="sm" variant="ghost" disabled={submitting} onClick={close}>
          {translate("cancel")}
        </Button>
        <Button size="sm" variant="primary" disabled={!isValid} loading={submitting} onClick={() => void run()}>
          {request.submitLabel ?? (titleParam ? translate("save") : translate("run"))}
        </Button>
      </HStack>
    </>
  );
  return (
    <Dialog.Root
      finalFocusEl={finalFocusEl}
      initialFocusEl={
        titleParam
          ? () => contentRef.current?.querySelector<HTMLInputElement>("input:not(:disabled)") ?? null
          : undefined
      }
      open={request !== null}
      size={titleParam ? "sm" : "lg"}
      scrollBehavior="inside"
      onOpenChange={(details) => !details.open && close()}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content
          ref={contentRef}
          display="flex"
          flexDirection="column"
          maxH="calc(100% - 48px)"
          onKeyDownCapture={(event) => handleDialogAcceptShortcut(event, () => void run(), isValid && !submitting)}
        >
          <Dialog.Header>
            <Stack gap="2xs" minW="0">
              <Dialog.Title>{request?.label ?? translate("runCommand")}</Dialog.Title>
              {request?.record.command.description ? (
                <Text textStyle="paragraph/XS/regular" color="fg.muted" truncate>
                  {request.record.command.description}
                </Text>
              ) : null}
            </Stack>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" disabled={submitting} />
            </Dialog.CloseTrigger>
          </Dialog.Header>
          <Dialog.Body flex="1" minH="0" p="0">
            <ScrollArea h="full" contentProps={{ px: "sm", py: "md" }}>
              {/* Fields carry the param editor's own row padding, so the form is a
                  flush stack of rows rather than rows spaced twice over. */}
              <Stack gap="0">{fields}</Stack>
            </ScrollArea>
          </Dialog.Body>
          <Dialog.Footer position="relative">{buttons}</Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
};
