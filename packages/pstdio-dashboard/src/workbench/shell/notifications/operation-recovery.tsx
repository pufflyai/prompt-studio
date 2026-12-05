import { Button, HStack, Spinner, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useSyncExternalStore } from "react";
import { extensionCommandOperation } from "../../extension-host/host/workbench-command-operation";
import type { WorkbenchCore } from "../../model";
import type {
  OperationPreview,
  OperationRecovery,
  OperationSourceCommand,
} from "../../model/registries/mutations/operation-types";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchActionErrors } from "./action-errors";

const inProject = (entry: { projectId?: string }, projectId?: string) =>
  entry.projectId === undefined || entry.projectId === projectId;

const isVisibleRecovery = (entry: OperationRecovery, projectId?: string) =>
  entry.projectUnavailable || inProject(entry, projectId);

const isVisibleProgress = (entry: OperationPreview, projectId?: string) =>
  entry.showPending && inProject(entry, projectId) && entry.status !== "unknown" && entry.status !== "unconfirmed";

const findVisibleRecovery = (workbench: WorkbenchCore, id: symbol) => {
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const projectId = workbench.pages.store.getState().projectId;
  return operations.getSnapshot().recovery.find((entry) => entry.id === id && isVisibleRecovery(entry, projectId));
};

const dismissVisibleRecovery = (workbench: WorkbenchCore, id: symbol) => {
  if (findVisibleRecovery(workbench, id)) getWorkbenchOperations(getWorkbenchQueries(workbench)).dismiss(id);
};

const recoveryMessage = ({ status, description, error }: OperationRecovery) => {
  if (status === "unknown") return description ?? "The result could not be confirmed.";
  return error instanceof Error ? error.message : "The change could not be confirmed.";
};

export const useOperationActivity = (workbench: WorkbenchCore) => {
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const snapshot = useSyncExternalStore(operations.subscribe, operations.getSnapshot, operations.getSnapshot);
  return {
    pending: snapshot.pending.filter((entry) => isVisibleProgress(entry, projectId)),
    recovery: snapshot.recovery.filter((entry) => isVisibleRecovery(entry, projectId)),
    dismissProgress: (id: symbol) => {
      const currentProject = workbench.pages.store.getState().projectId;
      if (operations.getSnapshot().pending.some((entry) => entry.id === id && isVisibleProgress(entry, currentProject)))
        operations.dismissProgress(id);
    },
    dismissRecovery: (id: symbol) => dismissVisibleRecovery(workbench, id),
  };
};

export const OperationProgressIndicator = ({ title }: { title: string }) => (
  <HStack gap="xs" role="status">
    <Spinner size="xs" />
    <Text textStyle="label/XS/medium">{title}</Text>
  </HStack>
);

const RecoverySourceButton = (props: {
  workbench: WorkbenchCore;
  command: OperationSourceCommand;
  isCurrent: () => boolean;
  onError: (error: unknown) => void;
}) => (
  <Button
    size="2xs"
    onClick={() => {
      if (props.isCurrent())
        void props.workbench.commands.executeCommand(props.command.id, props.command.args).catch(props.onError);
    }}
  >
    {props.command.label ?? "Return to source"}
  </Button>
);

export const OperationRecoveryItem = (props: { workbench: WorkbenchCore; entry: OperationRecovery }) => {
  const { workbench, entry } = props;
  const { id, sourceCommand, draft, status } = entry;
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const sourceIsCurrent = !entry.projectUnavailable && inProject(entry, projectId);
  const currentRecovery = () => findVisibleRecovery(workbench, id);
  const sourceIsStillCurrent = () => {
    const current = currentRecovery();
    return Boolean(current && !current.projectUnavailable);
  };
  const target = `system-errors.operation.${id.description ?? "recovery"}`;
  const report = (title: string) => workbench.notifications.captureActionError(title, target);
  const discard = () => {
    if (!currentRecovery()) return;
    try {
      operations.discard(id);
    } catch (error) {
      report("Discard draft")(error);
    }
  };
  const download = (file: File) => {
    const current = currentRecovery();
    if (!current?.files?.includes(file)) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const canInspect =
    sourceIsCurrent &&
    status === "unknown" &&
    (entry.domain === "resource.create" ||
      entry.domain === extensionCommandOperation ||
      (!sourceCommand && entry.source));
  return (
    <AlertMessage
      status={entry.dismissed ? "info" : "error"}
      title={entry.title}
      compact
      onClose={entry.dismissed ? undefined : () => dismissVisibleRecovery(workbench, id)}
      closeLabel={`Dismiss alert for ${entry.title}`}
    >
      <Text>{recoveryMessage(entry)}</Text>
      <HStack gap="xs" wrap="wrap">
        {sourceCommand && sourceIsCurrent ? (
          <RecoverySourceButton
            workbench={workbench}
            command={sourceCommand}
            isCurrent={sourceIsStillCurrent}
            onError={report("Return to source")}
          />
        ) : null}
        {canInspect && (
          <Button
            size="2xs"
            onClick={() => {
              if (!sourceIsStillCurrent()) return;
              workbench.commandPalette.open({
                view: "main",
                initialQuery: entry.domain === "resource.presentation" ? entry.source?.label : undefined,
              });
            }}
          >
            Inspect resources
          </Button>
        )}
        {entry.canCheck && sourceIsCurrent ? (
          <Button
            size="2xs"
            onClick={() => {
              if (sourceIsStillCurrent()) void operations.check(id);
            }}
          >
            Check again
          </Button>
        ) : null}
        {draft !== undefined ? (
          <>
            <Button
              size="2xs"
              onClick={() => {
                void Promise.resolve()
                  .then(() => {
                    const value = currentRecovery()?.draft;
                    if (value !== undefined)
                      return navigator.clipboard.writeText(typeof value === "string" ? value : JSON.stringify(value));
                  })
                  .catch(report("Copy draft"));
              }}
            >
              {entry.domain === extensionCommandOperation ? "Copy action details" : "Copy draft"}
            </Button>
            <Button size="2xs" variant="destructive" onClick={discard}>
              Discard draft
            </Button>
          </>
        ) : null}
        {entry.files?.map((file, index) => (
          <Button key={`${file.name}.${index}`} size="2xs" onClick={() => download(file)}>
            Download {file.name}
          </Button>
        ))}
        {draft === undefined && (entry.retired || status === "rejected") ? (
          <Button size="2xs" onClick={discard}>
            Clear
          </Button>
        ) : null}
      </HStack>
      <WorkbenchActionErrors workbench={workbench} target={target} anchored={false} />
    </AlertMessage>
  );
};
