import { Button, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, DeleteConfirmationModal } from "@pstdio/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useActionError } from "@/shared/components/use-action-error";
import { WorkbenchIcon } from "@/workbench/public/react";
import { CloudProjectDeletionAction } from "../../projects/components/cloud-project-deletion";
import { LocalProjectRemoval } from "../../projects/components/local-project-removal";
import { useLocalProjectDeletion } from "../../projects/data/local-project-deletion";
import { useCloudProjectCatalog } from "../../projects/data/project-catalog";
import { findDashboardProjectRow } from "../../projects/data/project-data";

interface ProjectDangerZoneProps {
  projectId?: string;
  onDeleted?: () => void;
}

interface DeletionAlertProps {
  title: string;
  children: ReactNode;
  action: ReactNode;
}

const DeletionAlert = ({ title, children, action }: DeletionAlertProps) => (
  <AlertMessage status="error" dismissible={false} compact size="md" w="full" title={title} endElement={action}>
    {children}
  </AlertMessage>
);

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
      <DeletionAlert
        title="Delete project"
        action={
          <Button size="sm" onClick={handleOpenDelete} disabled={!canDeleteProject}>
            <WorkbenchIcon name="Trash2" size="1em" />
            Delete project
          </Button>
        }
      >
        Delete this project and all related data. This action cannot be undone.
      </DeletionAlert>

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
      <Stack gap="md">
        {id && completedScope === scope && <Text role="status">Cloud project deleted</Text>}
        <LocalProjectDangerZone {...props} />
      </Stack>
    );

  return (
    <Stack gap="md">
      {entry?.actions.removeLocal && (
        <DeletionAlert
          title="Delete local version"
          action={
            <LocalProjectRemoval
              key={scope}
              id={id}
              name={project.name}
              account={account}
              login={cloud.login ?? undefined}
              onRemoved={props.onDeleted}
            />
          }
        >
          Remove downloaded Prompt Studio data from this device. Cloud and other devices keep their copies.
        </DeletionAlert>
      )}
      <DeletionAlert
        title="Delete cloud project"
        action={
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
        }
      >
        Permanently remove Cloud data and history. Downloaded copies stay as local projects.
        {entry && !entry.online && " Connect to Cloud to delete this project."}
      </DeletionAlert>
    </Stack>
  );
};
