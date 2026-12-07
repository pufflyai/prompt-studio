import { AlertMessage, DeleteConfirmationModal, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import { useActionError } from "@/shared/components/use-action-error";
import { WorkbenchIcon } from "../../../workbench/shell/shared/icon";
import { CloudProjectDeletionAction } from "../../projects/components/cloud-project-deletion";
import { LocalProjectRemoval } from "../../projects/components/local-project-removal";
import { useLocalProjectDeletion } from "../../projects/data/local-project-deletion";
import { useCloudProjectCatalog } from "../../projects/data/project-catalog";
import { findDashboardProjectRow } from "../../projects/data/project-data";

interface ProjectDangerZoneProps {
  projectId?: string;
  onDeleted?: () => void;
}

const LocalProjectDangerZone = (props: ProjectDangerZoneProps) => {
  const { projectId, onDeleted } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const deletion = useLocalProjectDeletion();
  const [isDeleteOpen, setDeleteOpen] = useState(false);
  const canDeleteProject = Boolean(projectId && !deletion.deleting(projectId));

  const handleOpenDelete = () => {
    if (!projectId) return;
    clearError();
    setDeleteOpen(true);
  };

  const handleCloseDelete = () => {
    setDeleteOpen(false);
  };

  const handleDeleteProject = async () => {
    if (!projectId) {
      throw new Error("Project id is required to delete projects.");
    }

    try {
      const name = findDashboardProjectRow(projectId)?.name;
      await deletion.remove(projectId, typeof name === "string" ? name : undefined);
      setDeleteOpen(false);
      onDeleted?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete project.";
      showError({
        title: "Delete project failed",
        description: message,
      });
      throw error;
    }
  };

  return (
    <>
      <SimpleCard variant="destructive" data-testid="project-danger-zone-card">
        <SimpleCardBody>
          <div
            className="dashboard-row"
            style={{ gap: "var(--pstdio-space-xl)", justifyContent: "space-between", flexWrap: "wrap" }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", flex: "1" }}>
              <p className="dashboard-label-body" style={{ fontWeight: 500, color: "var(--pstdio-fg-error)" }}>
                Delete project
              </p>
              <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                Delete this project and all related data. This action cannot be undone.
              </p>
            </div>
            <SdkButton
              data-size="sm"
              data-variant="destructive"
              onClick={handleOpenDelete}
              disabled={!canDeleteProject}
            >
              <WorkbenchIcon name="Trash2" size="1em" />
              Delete project
            </SdkButton>
          </div>
        </SimpleCardBody>
      </SimpleCard>

      <DeleteConfirmationModal
        open={isDeleteOpen}
        onClose={handleCloseDelete}
        onDelete={handleDeleteProject}
        confirmDisabled={!canDeleteProject}
        headline="Delete project?"
        notificationText="This removes the project and all related data."
        buttonText="Delete project"
      >
        {errorNotice}
      </DeleteConfirmationModal>
    </>
  );
};

export const ProjectDangerZone = (props: ProjectDangerZoneProps) => {
  const cloud = useCloudProjectCatalog(undefined, props.projectId, { includeLocalProject: true });
  const entry = cloud.data?.projects.find((project) => project.id === props.projectId);
  const deletion = cloud.data?.deletions.find((receipt) => receipt.projectId === props.projectId);
  const account = cloud.data?.account;
  const id = props.projectId;
  const [observed, setObserved] = useState<{ scope: string; name: string }>();
  const [completedScope, setCompletedScope] = useState<string>();
  const scope = JSON.stringify([id, cloud.scope]);
  useEffect(() => {
    if (id && account && deletion) setObserved({ scope, name: deletion.name });
  }, [id, account, deletion, scope]);
  const retained = account && observed?.scope === scope ? observed : undefined;
  const project = entry ?? deletion ?? retained;
  const knownLocal = id && !project && !cloud.accountId && cloud.data?.localProjectIds?.includes(id);
  if (
    !knownLocal &&
    (!cloud.accountKnown ||
      cloud.signInRequired ||
      (cloud.accountId && !cloud.signedIn) ||
      (cloud.signedIn && !project && (!cloud.data || !cloud.membershipKnown)))
  )
    return (
      <AlertMessage status="warning" role="status">
        {cloud.error?.message ?? "Connect to Cloud to check this project's copy before deleting it."}
      </AlertMessage>
    );
  if (!id || !project || completedScope === scope)
    return (
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        {id && completedScope === scope && <p role="status">Cloud project deleted</p>}
        <LocalProjectDangerZone {...props} />
      </div>
    );

  return (
    <SimpleCard variant="destructive" data-testid="project-danger-zone-card">
      <SimpleCardBody>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
          {entry?.actions.removeLocal && (
            <div
              className="dashboard-row"
              style={{ gap: "var(--pstdio-space-xl)", justifyContent: "space-between", flexWrap: "wrap" }}
            >
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", flex: "1" }}>
                <p className="dashboard-label-body" style={{ fontWeight: 500, color: "var(--pstdio-fg-error)" }}>
                  Delete local version
                </p>
                <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                  Remove downloaded Prompt Studio data from this device. Cloud and other devices keep their copies.
                </p>
              </div>
              <LocalProjectRemoval
                key={scope}
                id={id}
                name={project.name}
                account={account}
                login={cloud.login ?? undefined}
                onRemoved={props.onDeleted}
              />
            </div>
          )}
          <div
            className="dashboard-row"
            style={{ gap: "var(--pstdio-space-xl)", justifyContent: "space-between", flexWrap: "wrap" }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", flex: "1" }}>
              <p className="dashboard-label-body" style={{ fontWeight: 500, color: "var(--pstdio-fg-error)" }}>
                Delete cloud project
              </p>
              <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                Permanently remove Cloud data and history. Downloaded copies stay as local projects.
              </p>
              {entry && !entry.online && (
                <p style={{ color: "var(--ui-muted-foreground)" }}>Connect to Cloud to delete this project.</p>
              )}
            </div>
            <CloudProjectDeletionAction
              key={scope}
              id={id}
              name={project.name}
              account={account}
              login={cloud.login ?? undefined}
              canDelete={Boolean(entry?.actions.deleteCloud)}
              receipt={deletion}
              onSubmitted={() => account && setObserved({ scope, name: project.name })}
              onCompleted={() => setCompletedScope(scope)}
            />
          </div>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};
