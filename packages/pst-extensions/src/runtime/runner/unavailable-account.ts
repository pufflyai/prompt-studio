import type { ExtensionAccountApi } from "@pstdio/sdk/extensions";

const unavailableAccountCall = (): never => {
  throw new Error("The Cloud account is not available in this host.");
};
export const unavailableAccount: ExtensionAccountApi = {
  status: unavailableAccountCall,
  deployment: unavailableAccountCall,
  selectDeployment: unavailableAccountCall,
  workspaceSession: unavailableAccountCall,
  workspaceRequest: unavailableAccountCall,

  createTeam: unavailableAccountCall,
  readTeamMembership: unavailableAccountCall,
  writeTeamMembership: unavailableAccountCall,
  login: unavailableAccountCall,
  loginStatus: unavailableAccountCall,
  cancelLogin: unavailableAccountCall,
  logout: unavailableAccountCall,
  devices: unavailableAccountCall,
  renameDevice: unavailableAccountCall,
  removeDevice: unavailableAccountCall,
  projectSyncStatus: unavailableAccountCall,
  retryProjectSyncSource: unavailableAccountCall,
  syncProject: unavailableAccountCall,
  stopProjectSync: unavailableAccountCall,
  resolveReturnedChanges: unavailableAccountCall,
};
