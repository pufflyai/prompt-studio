import { apiLogger } from "../../lib/logger";
import type { RelayWorkbench } from "../relay/runtime";

export const admitPrivateProjects = async (
  connections: RelayWorkbench[],
  seal: (projectId: string) => Promise<unknown>,
) => {
  const admitted: RelayWorkbench[] = [];
  for (const connection of connections) {
    try {
      await seal(connection.workbenchId);
      admitted.push(connection);
    } catch {
      apiLogger.warn({ projectId: connection.workbenchId }, "Project sync is waiting for private data settlement");
    }
  }
  return admitted;
};
