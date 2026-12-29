import type { RouteDeps } from "../../features/deps";
import { createManagedProjectCopies } from "./managed-project-copies";
import type { createProjectCopyStore } from "./project-copy-store";
import { createProjectParticipant, createSessionApprovalCheck } from "./project-participant";
import { canPublishProjectExtensions } from "./project-publication-access";

type Owners = Parameters<typeof canPublishProjectExtensions>[0] &
  Parameters<typeof createProjectParticipant>[0] & { copies: ReturnType<typeof createProjectCopyStore> };

/** Checks what the signed-in person may do in a project, each time from the place where it syncs. */
export const createProjectAuthority = (projects: Pick<RouteDeps["projectService"], "get">, owners: Owners) => {
  const projectParticipant = createProjectParticipant(owners);
  return {
    projectParticipant,
    canApproveSession: createSessionApprovalCheck(owners.copies, projectParticipant),
    managedProjectCopies: createManagedProjectCopies({
      copies: owners.copies,
      login: owners.readLogin,
      exists: projects.get,
    }),
    canPublishProjectExtensions: canPublishProjectExtensions(owners),
  };
};
