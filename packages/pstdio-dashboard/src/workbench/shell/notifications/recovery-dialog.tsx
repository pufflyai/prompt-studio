import { Stack } from "@chakra-ui/react";
import { ScopedDialog as Dialog, ScrollArea } from "@pstdio/ui";
import { useEffect, useLayoutEffect } from "react";
import { createWorkbenchStore, type WorkbenchCore } from "../../model";
import { workbenchCommandPaletteMenuPath } from "../../model/registries/menus/workbench-menu-paths";
import type { InternalWorkbenchStore } from "../../model/shared/store/workbench-store";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { OperationProgressIndicator, OperationRecoveryItem, useOperationActivity } from "./operation-recovery";

export const recoverChangesCommandId = "workbench.system-activity.recover-changes";
const viewId = "workbench.system-activity.recovery";
const title = "Recover changes";

interface RecoveryDialogProps {
  workbench: WorkbenchCore;
  selection: InternalWorkbenchStore<{ operationId?: symbol }>;
  close: () => void;
}

const RecoveryDialog = ({ workbench, selection, close }: RecoveryDialogProps) => {
  const { recovery, reconciling } = useOperationActivity(workbench);
  const operationId = useWorkbenchStore(selection, (state) => state.operationId);
  const entries = operationId ? recovery.filter((entry) => entry.id === operationId) : recovery;
  const checking = reconciling.some((entry) => entry.id === operationId);
  const resolved = entries.length === 0 && !checking;
  useEffect(() => {
    if (resolved) close();
  }, [resolved, close]);
  return (
    <>
      <Dialog.Header>
        <Dialog.Title>{title}</Dialog.Title>
      </Dialog.Header>
      <ScrollArea maxH="65dvh" contentProps={{ paddingX: "md", paddingBottom: "md" }}>
        <Stack gap="sm">
          {entries.map((entry) => (
            <OperationRecoveryItem
              key={entry.id.description}
              workbench={workbench}
              entry={entry}
              onExit={close}
              onCheck={(id) => selection.setState({ operationId: id })}
            />
          ))}
          {checking && <OperationProgressIndicator title="Checking the result…" />}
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
    if (!registered) return;
    const selection = createWorkbenchStore<{ operationId?: symbol }>({
      name: "workbench.recovery.selection",
      initialState: {},
    });
    const view = workbench.views.registerView({
      id: viewId,
      title,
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
      { id: recoverChangesCommandId, label: title, category: "System activity" },
      {
        execute: (operationId: unknown) => {
          selection.setState({ operationId: typeof operationId === "symbol" ? operationId : undefined });
          return workbench.overlays.openOverlay(viewId, { title });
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
