import { getWriter } from "@/lib/sync/collections";

export const seedSidenavStory = (projectId: string) => {
  getWriter("settings")?.truncateAndWrite([
    {
      id: "global",
      teams_enabled: false,
      managed_extensions_enabled: false,
    },
  ]);
  getWriter("sessions")?.truncateAndWrite([
    sessionRow(projectId, "session-today-1", "Refactor sidenav", "completed", "2026-06-24T09:00:00Z", "workspace-1"),
    sessionRow(projectId, "session-today-2", "Investigate flaky test", "failed", "2026-06-24T08:00:00Z"),
    sessionRow(projectId, "session-yesterday", "Wire up board", "completed", "2026-06-23T15:00:00Z", "workspace-1"),
    sessionRow(
      projectId,
      "session-folder",
      "Read project files",
      "completed",
      "2026-06-23T14:00:00Z",
      "workspace-folder",
    ),
  ]);
  getWriter("workspaces")?.truncateAndWrite([
    {
      id: "workspace-1",
      provider_id: "pstdio.worktree",
      provider_capabilities_json: { files: "write", diff: true },
      project_id: projectId,
      name: "Mode-driven sidenav",
      branch: "feature/PS-107",
      root_path: "/repo/.pstdio/workspaces/PS-107",
      archived: false,
      workspace_shorthand: "PS-107_A1",
      setup_error: null,
      created_at: "2026-06-22T08:10:00Z",
      updated_at: "2026-06-24T09:00:00Z",
      deleted_at: null,
    },
    {
      id: "workspace-folder",
      project_id: projectId,
      name: "Project folder",
      is_default: true,
      provider_id: "pstdio.root",
      provider_capabilities_json: { files: "write", diff: false },
      root_path: "/repo",
      archived: false,
      workspace_shorthand: "default",
    },
  ]);
};
const sessionRow = (
  projectId: string,
  id: string,
  title: string,
  status: string,
  updatedAt: string,
  workspaceId?: string,
) => ({
  id,
  project_id: projectId,
  title,
  status,
  agent: null,
  last_selected_model: null,
  archived: false,
  last_request_started: updatedAt,
  last_request_ended: updatedAt,
  created_at: updatedAt,
  updated_at: updatedAt,
  deleted_at: null,
  ...(workspaceId ? { workspace_id: workspaceId } : {}),
});
