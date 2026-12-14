export interface Actor {
  workspaceId: string;
  runId?: string;
  pod: string;
}
export interface Pair {
  runnerExtension?: "pstdio.cloud-control" | "pocketcoder.pocketcoder";
  id: string;
  directory: string;
  source: string;
  sourceCommit: string;
  sourceDirty: boolean;
  sourceArchiveSha256?: string;
  kubectl: string;
  namespace: string;
  /** UID of the namespace's kube-root-ca.crt ConfigMap; binds test/down to the original cluster. */
  cluster?: string;
  name: string;
  deadline: string;
  provisioning?: { role: "owner" | "member"; command: string };
  owner?: Actor;
  member?: Actor;
  teamId?: string;
  projectId?: string;
  hiddenProjectId?: string;
  memberUserId?: string;
  required?: { extensionId: string; selectionId: string };
}
interface CommonConfig {
  managerOrigin: string;
  relayOrigin: string;
  cert: string;
  deadline: string;
}
export type WorkspaceConfig = CommonConfig &
  (
    | { role: "member" }
    | {
        role: "owner";
        databaseUrl: string;
        objectEndpoint: string;
        objectKey: string;
        objectSecret: string;
        controlToken: string;
        databaseRoleSecret: string;
        authSecret: string;
        key: string;
      }
  );
export interface Extension {
  id: string;
  extensionId: string;
  enabled: boolean;
  status: string;
  choiceRestriction?: string;
}
