import { ActionErrorSlot, AlertMessage, DeleteConfirmationModal } from "@pstdio/ui";
import { useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { getWorkbenchRenderers } from "../../model";
import type { WorkbenchCommandConfirmation } from "../../model/controllers/command-palette/command-palette-controller";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { type CommandParamFieldRenderer, CommandParamsDialog } from "./command-params-dialog";
import { RendererCreateDialog } from "./renderer-create-dialog";
import { ResourceCommandDialog } from "./resource-command-dialog";
import { singleResourceCommandParam } from "./resource-command-params";

interface PaletteParamsDialogProps {
  workbench: WorkbenchCore;
  renderParamField?: CommandParamFieldRenderer;
}

export const PaletteParamsDialog = (props: PaletteParamsDialogProps) => {
  const { workbench, renderParamField } = props;
  const request = useWorkbenchStore(workbench.commandPalette.store, (state) => state.paramsRequest);
  const confirmation = useWorkbenchStore(workbench.commandPalette.store, (state) => state.confirmation);
  const renderers = getWorkbenchRenderers(workbench);
  useWorkbenchStore(renderers.dataStore, (state) => state.renderers);
  const sourceCommandId = request?.args === undefined ? request?.action?.sourceCommandId : undefined;
  const commandId = sourceCommandId ?? request?.record.command.id;
  const creation =
    commandId &&
    renderers
      .listKanbanRenderers()
      .find((renderer) => renderer.createCommandId === commandId && renderer.createRow && renderer.onCreateRow);
  const resourceParam = singleResourceCommandParam(request);
  const closeParams = () => {
    if (workbench.commandPalette.getParamsRequest() === request) workbench.commandPalette.clearParams();
  };
  return (
    <>
      {confirmation ? <CommandConfirmationDialog key={confirmation.label} confirmation={confirmation} /> : null}
      {creation ? (
        <RendererCreateDialog
          key={creation.id}
          contribution={creation}
          workbench={workbench}
          resource={request?.context?.resource}
          placement={request?.context?.placement}
          onClose={closeParams}
        />
      ) : null}
      {!creation && request && resourceParam ? (
        <ResourceCommandDialog
          key={request.record.command.id}
          workbench={workbench}
          request={request}
          param={resourceParam}
          onClose={closeParams}
        />
      ) : null}
      {!creation && !resourceParam ? (
        <CommandParamsDialog
          workbench={workbench}
          request={request}
          renderParamField={renderParamField}
          executeOptionCommand={(id, args, signal) =>
            workbench.commands.executeCommand(id, args, { ...request?.context, signal })
          }
          prepareArgs={(input) =>
            workbench.commands.prepareCommandArgs(input.commandId, input.args, input.context, input.onArgsChange)
          }
          onClose={closeParams}
          onRun={async ({ commandId, args, context }) => {
            await workbench.commands.executeCommand(commandId, args, context);
          }}
        />
      ) : null}
    </>
  );
};

export const CommandConfirmationDialog = (props: { confirmation: WorkbenchCommandConfirmation }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { confirmation } = props;
  const [error, setError] = useState<string>();
  return (
    <DeleteConfirmationModal
      open
      headline={`${confirmation.label}?`}
      notificationText={confirmation.description ?? translate("cannotUndo")}
      buttonText={confirmation.buttonLabel ?? translate("delete")}
      onClose={() => confirmation.resolve(false)}
      onDelete={async () => {
        setError(undefined);
        try {
          await confirmation.onConfirm?.();
          confirmation.resolve(true);
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : translate("saveFailed"));
          throw caught;
        }
      }}
    >
      {error ? (
        <ActionErrorSlot>
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      ) : null}
    </DeleteConfirmationModal>
  );
};
