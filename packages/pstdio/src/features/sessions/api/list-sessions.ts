import { createClient } from "@pstdio/sdk/client";

type ListOptions = {
  details?: boolean;
  status?: string;
  agent?: string;
  workspaceId?: string;
  archived?: boolean;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  anchorType?: string;
  anchorId?: string;
};

export const listSessions = async (baseUrl: string, projectId: string, options?: ListOptions) => {
  const { details, status, archived, anchorType, anchorId, ...filters } = options ?? {};
  const { sessions } = createClient({ baseUrl });
  const rows = [];
  for await (const row of sessions.iterate(projectId, {
    ...filters,
    status: status?.split(",") as import("@pstdio/sdk/resources").SessionStatus[] | undefined,
    includeArchived: archived,
    anchor: anchorType && anchorId ? { type: anchorType, id: anchorId } : undefined,
  }))
    rows.push(details ? await sessions.get(row.id) : row);
  return rows;
};
