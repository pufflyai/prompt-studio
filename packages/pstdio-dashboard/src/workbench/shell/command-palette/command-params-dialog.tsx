import { Button, CloseButton, HStack, Input, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import {
  ActionErrorSlot,
  AlertMessage,
  ScopedDialog as Dialog,
  handleDialogAcceptShortcut,
  ScrollArea,
  UnresolvedSubmission,
  UnresolvedSubmissionError,
} from "@pstdio/ui";
import { Fragment, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { Command, RegisteredMenuItem, WorkbenchCommandExecutionContext, WorkbenchCore } from "../../model";
import { rememberSubmittedLabel } from "../../model/submitted-labels";
import { useCommandDialogFocus } from "./command-dialog-focus";
import type { ExecuteOptionCommand } from "./command-option-resolver";
import { CommandOptionStatus } from "./command-option-status";
import {
  buildCommandParamInitialValues,
  type CommandParamEntry,
  type CommandParamValue,
  isCommandFilesParamValue,
  listCommandParamEntries,
  mergeCommandParamArgs,
  mergePreparedValues,
  normalizeCommandParamValues,
  resolveCommandResourceParams,
  visibleCommandParams,
} from "./command-palette-params";
import { CommandParamField, type CommandParamFieldRenderer } from "./command-param-field";
import { useCommandOptions } from "./use-command-options";

export interface CommandParamsRequest {
  record: { command: Pick<Command, "id" | "label" | "description" | "params" | "resourceMutation"> };
  action?: RegisteredMenuItem;
  label: string;
  // Confirm-button label for the dialog (defaults to "Save" for rename commands, otherwise "Run").
  submitLabel?: string;
  args?: unknown;
  context?: WorkbenchCommandExecutionContext;
}

export type { CommandParamFieldProps, CommandParamFieldRenderer } from "./command-param-field";

interface CommandParamsDialogProps {
  inline?: boolean;
  disabled?: boolean;
  workbench?: WorkbenchCore;
  request: CommandParamsRequest | null;
  renderParamField?: CommandParamFieldRenderer;
  executeOptionCommand?: ExecuteOptionCommand;
  prepareArgs?: (input: {
    commandId: string;
    args: unknown;
    context?: WorkbenchCommandExecutionContext;
    onArgsChange: (args: unknown) => void;
  }) => Promise<unknown>;
  /** @deprecated Failed submissions stay open and display their error in the dialog. */
  onRunError?: (label: string, error: unknown) => void;
  onClose: () => void;
  onRun: (input: {
    commandId: string;
    args: unknown;
    context?: WorkbenchCommandExecutionContext;
    label: string;
  }) => Promise<void>;
}

const isFilled = (entry: CommandParamEntry, value: CommandParamValue) => {
  if (entry.type === "boolean") return value !== undefined;
  if (isCommandFilesParamValue(value)) return value.refs.length + value.uploads.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "string" && value.length > 0;
};

export const CommandParamsDialog = (props: CommandParamsDialogProps) => {
  const [current, setCurrent] = useState({ request: props.request, revision: 0 });
  if (current.request !== props.request) {
    setCurrent({ request: props.request, revision: current.revision + 1 });
  }
  return props.request ? <CommandParamsForm key={current.revision} {...props} request={props.request} /> : null;
};

const CommandParamsForm = (props: CommandParamsDialogProps & { request: CommandParamsRequest }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { request, renderParamField, prepareArgs, executeOptionCommand, onClose, onRun } = props;
  const [values, setValues] = useState<Record<string, CommandParamValue>>(() =>
    buildCommandParamInitialValues(
      request.record.command.params,
      request.args,
      request.context,
      request.record.command.resourceMutation,
    ),
  );
  const [resolved] = useState(() =>
    resolveCommandResourceParams(request.record.command.params, request.args, request.context),
  );
  const [error, setError] = useState<string | undefined>();
  const [unresolved, setUnresolved] = useState<UnresolvedSubmissionError>();
  const [submitting, setSubmitting] = useState(false);
  const [customFieldErrors, setCustomFieldErrors] = useState<Record<string, string | undefined>>({});
  const visible = visibleCommandParams(request.record.command.params, values, resolved);
  const entries = listCommandParamEntries(visible);
  const contentRef = useRef<HTMLDivElement>(null);
  const finalFocusEl = useCommandDialogFocus(props.workbench);
  const rename = request.record.command.resourceMutation;
  const titleParam = rename?.kind === "rename" ? rename.labelParam : undefined;

  const close = () => {
    if (submitting) return;
    onClose();
  };

  const [enteredLabel, setEnteredLabel] = useState<CommandParamValue>();
  const setValue = (key: string, value: CommandParamValue) => {
    if (key === titleParam) setEnteredLabel(value);
    setValues((current) => ({ ...current, [key]: value }));
  };

  const activeValues = Object.fromEntries(entries.map(({ key }) => [key, values[key]]));
  const options = useCommandOptions(
    request.record.command.params ?? {},
    activeValues,
    executeOptionCommand,
    setValue,
    resolved,
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const failSubmission = (caught: unknown) => {
    if (caught instanceof UnresolvedSubmissionError) setUnresolved(caught);
    else setError(caught instanceof Error ? caught.message : translate("commandFailed"));
  };

  const validationErrors = () => {
    const invalid = options.validate(activeValues);
    for (const { key } of entries) {
      const fieldError = customFieldErrors[key];
      if (fieldError) invalid[key] = fieldError;
    }
    return invalid;
  };
  const run = async () => {
    if (props.disabled || submitting || unresolved) return;
    const invalid = validationErrors();
    setFieldErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    setSubmitting(true);
    setError(undefined);
    let accepted = false;
    try {
      const params = normalizeCommandParamValues(visible, values);
      const args = mergeCommandParamArgs(request.args, { ...resolved, ...params }, request.record.command.params);
      const preparedArgs = prepareArgs
        ? await prepareArgs({
            commandId: request.record.command.id,
            args,
            context: request.context,
            onArgsChange: (nextArgs) =>
              setValues((current) =>
                mergePreparedValues(
                  current,
                  visible,
                  nextArgs,
                  request.context,
                  request.record.command.resourceMutation,
                ),
              ),
          })
        : args;
      const submission = {
        commandId: request.record.command.id,
        args: preparedArgs,
        context: {
          ...request.context,
          onAdmitted: () => {
            accepted = true;
            onClose();
          },
        },
        label: request.label,
      };
      await onRun(submission);
      if (submission.commandId === "pstdio.session-browser.command.rename" && enteredLabel === params.title)
        rememberSubmittedLabel("session", resolved.sessionId, enteredLabel);
      if (!accepted) onClose();
    } catch (caught) {
      // After admission the operation owns both the failure and the submitted draft.
      if (!accepted) failSubmission(caught);
    } finally {
      if (!accepted) setSubmitting(false);
    }
  };

  const isValid =
    !props.disabled &&
    (!titleParam || String(values[titleParam] ?? "").trim().length > 0) &&
    !unresolved &&
    Object.keys(validationErrors()).length === 0 &&
    entries.every((entry) => !entry.required || isFilled(entry, values[entry.key]));

  const fieldsDisabled = submitting || Boolean(props.disabled);
  const FieldContainer = props.inline ? Stack : Fragment;
  const fields = (
    <>
      {entries.map((entry) => {
        const state = options.states[entry.key];
        const dynamic = entry.options && !Array.isArray(entry.options);
        const fullWidth = props.inline || entry.key === titleParam;
        const fieldProps = {
          fullWidth,
          changeDelay: fullWidth ? 0 : undefined,
          entry: dynamic ? { ...entry, options: state?.options ?? [] } : entry,
          value: values[entry.key],
          disabled: fieldsDisabled || Boolean(dynamic && state?.status !== "ready"),
          onChange: (value: CommandParamValue) => setValue(entry.key, value),
          onUpdateValue: (update: (current: CommandParamValue) => CommandParamValue) =>
            setValues((current) => ({ ...current, [entry.key]: update(current[entry.key]) })),
          onValidationChange: (error: string | undefined) =>
            setCustomFieldErrors((current) =>
              current[entry.key] === error ? current : { ...current, [entry.key]: error },
            ),
        };
        const custom = renderParamField?.({ ...fieldProps, context: request?.context });
        return (
          <FieldContainer key={entry.key}>
            {entry.key === titleParam && entry.type === "text" ? (
              <Stack px="sm" py="2xs">
                <Input
                  aria-label={entry.label ?? translate("name")}
                  placeholder={entry.label ?? translate("name")}
                  value={String(values[entry.key] ?? "")}
                  disabled={fieldProps.disabled}
                  aria-invalid={Boolean(fieldErrors[entry.key])}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setValue(entry.key, event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.defaultPrevented &&
                      !event.nativeEvent.isComposing &&
                      isValid &&
                      !submitting
                    ) {
                      event.preventDefault();
                      void run();
                    }
                  }}
                />
              </Stack>
            ) : (
              (custom ?? <CommandParamField {...fieldProps} />)
            )}
            {dynamic ? <CommandOptionStatus state={state} onRetry={() => options.retry(entry.key)} /> : null}
            {fieldErrors[entry.key] ? (
              <Text role="alert" px="sm" textStyle="paragraph/XS/regular" color="fg.error">
                {fieldErrors[entry.key]}
              </Text>
            ) : null}
          </FieldContainer>
        );
      })}
    </>
  );
  const buttons = (
    <>
      {unresolved ? <UnresolvedSubmission submission={unresolved} onClose={close} onDiscard={close} /> : null}
      {error ? (
        <ActionErrorSlot edge="above">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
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
  if (props.inline)
    return (
      <Stack gap="md" borderTopWidth="1px" borderColor="border.subtle" pt="sm">
        <SimpleGrid
          columns={2}
          gap="sm"
          css={{ "@container settings (max-width: 27rem)": { gridTemplateColumns: "minmax(0, 1fr)" } }}
        >
          {fields}
        </SimpleGrid>
        <HStack justify="end" position="relative">
          {buttons}
        </HStack>
      </Stack>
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
