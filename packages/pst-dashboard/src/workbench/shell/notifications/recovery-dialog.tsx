import { Stack } from "@chakra-ui/react";
import { ScopedDialog as Dialog, ScrollArea } from "@pstdio/ui";
import { useEffect, useLayoutEffect, useState } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { createWorkbenchStore, type WorkbenchCore } from "../../model";
import { workbenchCommandPaletteMenuPath } from "../../model/registries/menus/workbench-menu-paths";
import type { InternalWorkbenchStore } from "../../model/shared/store/workbench-store";
import { workbenchRecoveryAvailableContextKey } from "../../model/workbench-built-ins";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { OperationProgressIndicator, OperationRecoveryItem, useOperationActivity } from "./operation-recovery";

export const recoverChangesCommandId = "workbench.system-activity.recover-changes";
const viewId = "workbench.system-activity.recovery";

interface RecoveryDialogProps {
  workbench: WorkbenchCore;
  selection: InternalWorkbenchStore<{ operationId?: symbol }>;
  close: () => void;
}

const RecoveryDialog = ({ workbench, selection, close }: RecoveryDialogProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { recovery, reconciling } = useOperationActivity(workbench);
  const operationId = useWorkbenchStore(selection, (state) => state.operationId);
  const [checkingIds, setCheckingIds] = useState<ReadonlySet<symbol>>(() => new Set());
  const entries = operationId ? recovery.filter((entry) => entry.id === operationId) : recovery;
  const checking = reconciling.filter(({ id }) => (operationId ? id === operationId : checkingIds.has(id)));
  const resolved = entries.length === 0 && checking.length === 0;
  const trackCheck = (id: symbol, result: Promise<void>) => {
    setCheckingIds((ids) => new Set([...ids, id]));
    const clear = () => setCheckingIds((ids) => new Set([...ids].filter((current) => current !== id)));
    void result.then(clear, clear);
  };
  useEffect(() => {
    if (resolved) close();
  }, [resolved, close]);
  return (
    <>
      <Dialog.Header>
        <Dialog.Title>{translate("recoverChanges")}</Dialog.Title>
      </Dialog.Header>
      <ScrollArea maxH="65dvh" contentProps={{ paddingX: "md", paddingBottom: "md" }}>
        <Stack gap="sm">
          {entries.map((entry) => (
            <OperationRecoveryItem
              key={entry.id.description}
              workbench={workbench}
              entry={entry}
              onExit={close}
              onDiscard={operationId ? close : undefined}
              onCheck={(result) => trackCheck(entry.id, result)}
            />
          ))}
          {checking.map(({ id }) => (
            <OperationProgressIndicator key={id.description} title={translate("checkingResult")} />
          ))}
        </Stack>
      </ScrollArea>
    </>
  );
};

export const useRecoveryDialog = (workbench: WorkbenchCore, hasRecovery: boolean) => {
  const open = useWorkbenchStore(workbench.layout.store, (state) =>
    state.layout.regions.overlay.widgets.some((widget) => widget.viewId === viewId),
  );
  const registered = hasRecovery || open;
  useLayoutEffect(() => {
    if (!hasRecovery) return;
    const scope = workbench.context.createScope(recoverChangesCommandId);
    scope.set(workbenchRecoveryAvailableContextKey, true);
    return () => scope.dispose();
  }, [workbench, hasRecovery]);
  useLayoutEffect(() => {
    if (!registered) return;
    const selection = createWorkbenchStore<{ operationId?: symbol }>({
      name: "workbench.recovery.selection",
      initialState: {},
    });
    const view = workbench.views.registerView({
      id: viewId,
      title: workbenchText("recoverChanges"),
      body: {
        kind: "react",
        render: ({ instance }) => {
          const isCurrent = workbench.overlays.captureInvocation(instance.instanceId);
          return (
            <RecoveryDialog
              workbench={workbench}
              selection={selection}
              close={() => {
                if (isCurrent?.()) workbench.overlays.closeOverlay(instance.instanceId);
              }}
            />
          );
        },
      },
    });
    const overlay = workbench.overlays.registerOverlay({ id: viewId, viewId, config: { size: "md" } });
    const command = workbench.commands.registerCommand(
      {
        id: recoverChangesCommandId,
        get label() {
          return workbenchText("recoverChanges");
        },
        category: "System activity",
      },
      {
        execute: (operationId: unknown) => {
          selection.setState({ operationId: typeof operationId === "symbol" ? operationId : undefined });
          return workbench.overlays.openOverlay(viewId, { title: workbenchText("recoverChanges") });
        },
      },
    );
    const menuItem = workbench.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
      commandId: recoverChangesCommandId,
    });
    return () => {
      menuItem.dispose();
      command.dispose();
      overlay.dispose();
      view.dispose();
      selection.dispose();
    };
  }, [workbench, registered]);
};
