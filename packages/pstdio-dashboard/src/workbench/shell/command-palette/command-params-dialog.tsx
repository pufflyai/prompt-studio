import {
  ActionErrorSlot,
  AlertMessage,
  handleDialogAcceptShortcut,
  ScopedDialogContent,
  ScrollArea,
  UnresolvedSubmission,
  UnresolvedSubmissionError,
  useUiPortalContainer,
  useUiScope,
} from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogTitle } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { BusyButton } from "../../../shared/components/busy-button";
import type { Command, RegisteredMenuItem, WorkbenchCommandExecutionContext } from "../../model";
import type { ExecuteOptionCommand } from "./command-option-resolver";
import { CommandOptionStatus } from "./command-option-status";
import {
  buildCommandParamInitialValues,
  type CommandParamEntry,
  type CommandParamValue,
  isCommandFilesParamValue,
  listCommandParamEntries,
  mergeCommandParamArgs,
  normalizeCommandParamValues,
  resolveCommandResourceParams,
} from "./command-palette-params";
import { CommandParamField, type CommandParamFieldRenderer } from "./command-param-field";
import { useCommandOptions } from "./use-command-options";

export interface CommandParamsRequest {
  record: { command: Pick<Command, "id" | "label" | "description" | "params" | "resourceMutation"> };
  action?: RegisteredMenuItem;
  label: string;
  // Confirm-button label for the dialog (defaults to "Rename" for rename commands, otherwise "Run").
  submitLabel?: string;
  args?: unknown;
  context?: WorkbenchCommandExecutionContext;
}

export type { CommandParamFieldProps, CommandParamFieldRenderer } from "./command-param-field";

interface CommandParamsDialogProps {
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
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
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
  const entries = listCommandParamEntries(request?.record.command.params);
  const contentRef = useRef<HTMLDivElement>(null);
  const rename = request.record.command.resourceMutation;
  const titleParam = rename?.kind === "rename" ? rename.labelParam : undefined;

  const close = () => {
    if (submitting) return;
    onClose();
  };

  const setValue = (key: string, value: CommandParamValue) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const options = useCommandOptions(
    request.record.command.params ?? {},
    values,
    executeOptionCommand,
    setValue,
    resolved,
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const failSubmission = (caught: unknown) => {
    if (caught instanceof UnresolvedSubmissionError) setUnresolved(caught);
    else setError(caught instanceof Error ? caught.message : "Command failed.");
  };

  const run = async () => {
    if (submitting || unresolved) return;
    const invalid = options.validate(values);
    Object.assign(invalid, Object.fromEntries(Object.entries(customFieldErrors).filter(([, error]) => error)));
    setFieldErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    setSubmitting(true);
    setError(undefined);
    let accepted = false;
    try {
      const params = normalizeCommandParamValues(request.record.command.params, values);
      const args = mergeCommandParamArgs(request.args, { ...resolved, ...params }, request.record.command.params);
      const preparedArgs = prepareArgs
        ? await prepareArgs({
            commandId: request.record.command.id,
            args,
            context: request.context,
            onArgsChange: (nextArgs) =>
              setValues(
                buildCommandParamInitialValues(
                  request.record.command.params,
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
      if (!accepted) onClose();
    } catch (caught) {
      // After admission the operation owns both the failure and the submitted draft.
      if (!accepted) failSubmission(caught);
    } finally {
      if (!accepted) setSubmitting(false);
    }
  };

  const isValid =
    !unresolved &&
    Object.keys(options.validate(values)).length === 0 &&
    !Object.values(customFieldErrors).some(Boolean) &&
    entries.every((entry) => !entry.required || isFilled(entry, values[entry.key]));

  return (
    <Dialog
      open={active}
      container={container}
      onOpenChange={(open, details) => {
        if (!open) {
          details.cancel();
          close();
        }
      }}
    >
      <DialogBackdrop />
      <ScopedDialogContent
        className="workbench-overlay-content"
        data-size="lg"
        contentRef={contentRef}
        style={{ maxHeight: "calc(100% - 48px)" }}
        initialFocus={
          titleParam ? () => contentRef.current?.querySelector<HTMLInputElement>("input:not(:disabled)") : undefined
        }
        onKeyDownCapture={(event) => handleDialogAcceptShortcut(event, () => void run(), isValid && !submitting)}
      >
        <header className="workbench-dialog-header">
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
            <DialogTitle>{request?.label ?? "Run command"}</DialogTitle>
            {request?.record.command.description ? (
              <p
                className="dashboard-text-caption"
                style={{
                  fontWeight: 400,
                  color: "var(--ui-muted-foreground)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {request.record.command.description}
              </p>
            ) : null}
          </div>

          <SdkButton disabled={submitting} data-variant="ghost" data-size="xs" aria-label="Close" onClick={close}>
            <X aria-hidden="true" size={14} />
          </SdkButton>
        </header>
        <div className="workbench-page-dialog-body" style={{ flex: 1 }}>
          <ScrollArea
            contentProps={{
              style: { paddingInline: "var(--pstdio-space-sm)", paddingBlock: "var(--pstdio-space-md)" },
            }}
            style={{ height: "100%" }}
          >
            {/* Fields carry the param editor's own row padding, so the form is a
                  flush stack of rows rather than rows spaced twice over. */}
            <div className="dashboard-stack" style={{ gap: 0 }}>
              {entries.map((entry) => {
                const state = options.states[entry.key];
                const dynamic = entry.options && !Array.isArray(entry.options);
                const fieldProps = {
                  fullWidth: entry.key === titleParam,
                  changeDelay: entry.key === titleParam ? 0 : undefined,
                  entry: dynamic ? { ...entry, options: state?.options ?? [] } : entry,
                  value: values[entry.key],
                  disabled: submitting || Boolean(dynamic && state?.status !== "ready"),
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
                  <Fragment key={entry.key}>
                    {custom ?? <CommandParamField {...fieldProps} />}
                    {dynamic ? <CommandOptionStatus state={state} onRetry={() => options.retry(entry.key)} /> : null}
                    {fieldErrors[entry.key] ? (
                      <p
                        role="alert"
                        className="dashboard-text-caption"
                        style={{
                          paddingInline: "var(--pstdio-space-lg)",
                          fontWeight: 400,
                          color: "var(--pstdio-fg-error)",
                        }}
                      >
                        {fieldErrors[entry.key]}
                      </p>
                    ) : null}
                  </Fragment>
                );
              })}
            </div>
          </ScrollArea>
        </div>
        <footer className="workbench-dialog-footer">
          {unresolved ? <UnresolvedSubmission submission={unresolved} onClose={close} onDiscard={close} /> : null}
          {error ? (
            <ActionErrorSlot edge="above">
              <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
            </ActionErrorSlot>
          ) : null}
          <div className="dashboard-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
            <SdkButton data-size="sm" data-variant="ghost" disabled={submitting} onClick={close}>
              Cancel
            </SdkButton>
            <BusyButton
              disabled={!isValid}
              onClick={() => void run()}
              data-size="sm"
              data-variant="solid"
              busy={submitting}
            >
              {request?.submitLabel ?? (titleParam ? "Rename" : "Run")}
            </BusyButton>
          </div>
        </footer>
      </ScopedDialogContent>
    </Dialog>
  );
};
