import { Button, HStack, Spinner, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useSyncExternalStore } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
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

export const recoveryMessage = ({ status, description, error }: OperationRecovery) => {
  if (status === "unknown") return description ?? workbenchText("resultUnconfirmed");
  return error instanceof Error ? error.message : workbenchText("changeUnconfirmed");
};

const recoverySourceActions = (entry: OperationRecovery, available: boolean) => ({
  sourceCommand: available ? entry.sourceCommand : undefined,
  canCheck: available && entry.canCheck,
  canInspect:
    available &&
    entry.status === "unknown" &&
    (entry.domain === "resource.create" ||
      entry.domain === extensionCommandOperation ||
      (!entry.sourceCommand && Boolean(entry.source))),
});

export const canReviewRecovery = (entry: OperationRecovery) => {
  const { sourceCommand, canCheck, canInspect } = recoverySourceActions(entry, !entry.projectUnavailable);
  return Boolean(
    sourceCommand ||
      canCheck ||
      canInspect ||
      entry.draft !== undefined ||
      entry.files?.length ||
      entry.retired ||
      entry.status === "rejected",
  );
};

export const useOperationActivity = (workbench: WorkbenchCore) => {
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const snapshot = useSyncExternalStore(operations.subscribe, operations.getSnapshot, operations.getSnapshot);
  return {
    pending: snapshot.pending.filter((entry) => isVisibleProgress(entry, projectId)),
    reconciling: snapshot.pending.filter((entry) => entry.status === "reconciling" && inProject(entry, projectId)),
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
  onNavigate?: () => void;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, command, isCurrent, onNavigate } = props;
  const label = command.label ?? translate("returnSource");
  const navigate = () => {
    if (!isCurrent()) return;
    // Close before navigating so the destination cannot restore this overlay from the previous layout.
    onNavigate?.();
    void workbench.commands.executeCommand(command.id, command.args).catch((error: unknown) => {
      workbench.notifications.show({
        level: "error",
        title: `${label} failed`,
        message: error instanceof Error ? error.message : String(error),
      });
    });
  };
  return (
    <Button size="2xs" onClick={navigate}>
      {label}
    </Button>
  );
};

export const OperationRecoveryItem = (props: {
  workbench: WorkbenchCore;
  entry: OperationRecovery;
  onExit?: () => void;
  onDiscard?: () => void;
  onCheck?: (checking: Promise<void>) => void;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, entry, onExit, onDiscard, onCheck } = props;
  const { id, draft, status } = entry;
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const sourceIsCurrent = !entry.projectUnavailable && inProject(entry, projectId);
  const { sourceCommand, canCheck, canInspect } = recoverySourceActions(entry, sourceIsCurrent);
  const currentRecovery = () => findVisibleRecovery(workbench, id);
  const sourceIsStillCurrent = () => {
    const current = currentRecovery();
    return Boolean(current && !current.projectUnavailable);
  };
  const target = `system-errors.operation.${id.description ?? "recovery"}`;
  const report = (title: string) => workbench.notifications.captureActionError(title, target);
  const commandAttempt = entry.domain === extensionCommandOperation;
  const copyLabel = commandAttempt ? translate("copyActionDetails") : translate("copyDraft");
  const discardLabel = commandAttempt ? translate("discardAttempt") : translate("discardDraft");
  const discard = () => {
    if (!currentRecovery()) return;
    try {
      operations.discard(id);
      onDiscard?.();
    } catch (error) {
      report(discardLabel)(error);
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
  return (
    <AlertMessage status={entry.dismissed ? "info" : "error"} title={entry.title} compact>
      <Text>{recoveryMessage(entry)}</Text>
      {commandAttempt && status === "unknown" && <Text>{translate("checkBeforeDiscard")}</Text>}
      <HStack gap="xs" wrap="wrap">
        {sourceCommand ? (
          <RecoverySourceButton
            workbench={workbench}
            command={sourceCommand}
            isCurrent={sourceIsStillCurrent}
            onNavigate={onExit}
          />
        ) : null}
        {canInspect && (
          <Button
            size="2xs"
            onClick={() => {
              if (!sourceIsStillCurrent()) return;
              onExit?.();
              workbench.commandPalette.open({
                view: "main",
                initialQuery: entry.domain === "resource.presentation" ? entry.source?.label : undefined,
              });
            }}
          >
            {translate("inspectResources")}
          </Button>
        )}
        {canCheck ? (
          <Button
            size="2xs"
            onClick={() => {
              if (!sourceIsStillCurrent()) return;
              const checking = operations.check(id);
              if (checking) onCheck?.(checking);
            }}
          >
            {translate("checkAgain")}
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
                  .catch(report(copyLabel));
              }}
            >
              {copyLabel}
            </Button>
            <Button size="2xs" variant="destructive" onClick={discard}>
              {discardLabel}
            </Button>
          </>
        ) : null}
        {entry.files?.map((file, index) => (
          <Button key={`${file.name}.${index}`} size="2xs" onClick={() => download(file)}>
            {translate("download")} {file.name}
          </Button>
        ))}
        {draft === undefined && (entry.retired || status === "rejected") ? (
          <Button size="2xs" onClick={discard}>
            {translate("clear")}
          </Button>
        ) : null}
      </HStack>
      <WorkbenchActionErrors workbench={workbench} target={target} anchored={false} />
    </AlertMessage>
  );
};
