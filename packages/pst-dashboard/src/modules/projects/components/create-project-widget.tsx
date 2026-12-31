import { useEffect, useState, useSyncExternalStore } from "react";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { FolderPicker } from "@/shared/filesystem/folder-picker";
import { useTeamsEnabled } from "@/shared/settings/synced-settings";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { getProjectCreation, type ProjectReceipt, projectCreationPresentation } from "../data/project-creation";
import { projectPlace, useChangePlace } from "../data/project-place";

interface CreateProjectWidgetProps {
  input: WorkbenchPanelRenderInput;
  onProjectOpening?: (project: Promise<{ id: string; created?: boolean }>) => Promise<void>;
}
export const CreateProjectWidget = (props: CreateProjectWidgetProps) => {
  const { input, onProjectOpening } = props;
  const { teamAccountId: team, yourDevices } = input.instance.pageContext?.params ?? {};
  const teamAccountId = typeof team === "string" ? team : undefined;
  const inCloud = Boolean(teamAccountId || yourDevices);
  const teamsEnabled = useTeamsEnabled();
  useEffect(() => {
    if (inCloud && !teamsEnabled) input.workbench.layout.removeWidgetPlacement(input.instance.instanceId);
  }, [inCloud, teamsEnabled, input.workbench, input.instance.instanceId]);
  const creation = getProjectCreation();
  const snapshot = useSyncExternalStore(creation.subscribe, creation.read, creation.read);
  const presentation = projectCreationPresentation(snapshot, teamAccountId);
  const changePlace = useChangePlace();
  const [openError, setOpenError] = useState<string>();
  const openProject = async (path: string) => {
    setOpenError(undefined);
    const initialProjectId = getDashboardSelectedProjectId(input.workbench);
    const available = onProjectOpening ? Promise.withResolvers<ProjectReceipt>() : undefined;
    const creating = creation.open(path, teamAccountId, available?.resolve, Boolean(yourDevices));
    const opened = available ? Promise.race([creating, available.promise]) : creating;
    const setup = onProjectOpening?.(opened);
    // The project is ready to use before it syncs. The Cloud item shows a failure and offers the choice again.
    if (yourDevices)
      void creating.then(
        async ({ id }) => {
          // The folder can hold a project that a team already has. Opening it must not stop the sharing.
          const status = getDashboardAccountStatusQuery();
          await status.refresh().catch(() => undefined);
          if (projectPlace(status.getSnapshot().data, id) === "device")
            changePlace.mutate({ projectId: id, to: "you" });
        },
        () => undefined,
      );
    try {
      const project = await opened;
      if (getDashboardSelectedProjectId(input.workbench) !== initialProjectId) return;
      await input.workbench.commands.executeCommand(dashboardCommandIds.selectProject, {
        project: { id: project.id, name: project.name },
      });
      input.workbench.layout.removeWidgetPlacement(input.instance.instanceId);
      await Promise.all([setup, creating]);
    } catch (error) {
      setOpenError(error instanceof Error ? error.message : undefined);
    }
  };
  if (inCloud && !teamsEnabled) return null;
  return (
    <FolderPicker
      isOpening={presentation.isOpening}
      error={presentation.error ?? openError}
      initialPath={presentation.path}
      onSelect={openProject}
      onClose={() => input.workbench.layout.removeWidgetPlacement(input.instance.instanceId)}
    />
  );
};
