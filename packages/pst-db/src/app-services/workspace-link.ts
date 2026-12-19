export const workspaceSessionLink = (session: { id: string; workspace_id: string | null; created_at: string }) =>
  session.workspace_id
    ? { id: session.id, session_id: session.id, workspace_id: session.workspace_id, created_at: session.created_at }
    : null;
