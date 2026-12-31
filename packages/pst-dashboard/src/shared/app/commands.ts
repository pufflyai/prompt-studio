export const dashboardCommandIds = {
  chooseProjectFolder: "dashboard.chooseProjectFolder",
  clearSelectedProject: "dashboard.clearSelectedProject",
  retryProjectTools: "dashboard.retryProjectTools",
  openProjectSetup: "dashboard.openProjectSetup",
  createProject: "dashboard.createProject",
  switchSession: "dashboard.switchSession",
  createSession: "dashboard.createSession",
  renameSession: "dashboard.renameSession",
  forkSession: "dashboard.forkSession",
  archiveSession: "dashboard.archiveSession",
  deleteSession: "dashboard.deleteSession",
  openCommandPalette: "dashboard.openCommandPalette",
  openExtensions: "dashboard.openExtensions",
  openCurrentWorkspace: "dashboard.openCurrentWorkspace",
  openDiscord: "dashboard.openDiscord",
  openDocs: "dashboard.openDocs",
  openFile: "dashboard.openFile",
  openSessionPanel: "dashboard.openSessionPanel",
  openProjects: "dashboard.openProjects",
  openSessions: "dashboard.openSessions",
  openShortcuts: "dashboard.openShortcuts",
  openWorkspaceTerminal: "dashboard.openWorkspaceTerminal",
  productInfo: "dashboard.productInfo",
  selectProject: "dashboard.selectProject",
} as const;

/** Without arguments, the new project stays on this device. */
/** Where a new project syncs: with a team, or on all devices of this person. */
export type CreateProjectArgs = { teamAccountId: string } | { teamAccountId?: undefined; yourDevices: true };

export interface SelectProjectInput {
  cloudCopyChoice?: boolean;
  project: {
    id: string;
    name: string;
  };
}
