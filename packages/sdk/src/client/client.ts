import { type AccountClient, createAccountClient } from "./account";
import { type AgentClient, createAgentClient } from "./agents";
import { type AssetsClient, createAssetsClient } from "./assets";
import { type AutomationClient, createAutomationClient } from "./automation";
import { type BoardViewsClient, createBoardViewsClient } from "./board-views";
import { createExtensionClient, type ExtensionClient } from "./extensions";
import { createFilesystemClient, type FilesystemClient } from "./filesystem";
import { createLinkIconsClient, type LinkIconsClient } from "./link-icons";
import { createNativeDocumentsClient, type NativeDocumentsClient } from "./native-documents";
import { createNotificationsClient, type NotificationsClient } from "./notifications";
import { createProjectClient, type ProjectClient } from "./projects";
import type { ClientOptions } from "./request";
import { createRequest } from "./request";
import { createResourceActivityClient, type ResourceActivityClient } from "./resource-activity";
import { createResourceAnchorsClient, type ResourceAnchorsClient } from "./resource-anchors";
import { createResourceChangesClient } from "./resource-changes";
import { createRuntimeClient, type RuntimeClient } from "./runtime";
import { createSessionStreamTransport } from "./session-stream";
import { createSessionClient, type SessionClient } from "./sessions";
import { createSettingsClient, type SettingsClient } from "./settings";
import { createSkillClient, type SkillClient } from "./skills";
import { createSyncClient, type SyncClient } from "./sync";
import { createTextTransportClient, type TextEditingTransportClient } from "./text-editing";
import { createWorkspaceClient, type WorkspaceClient } from "./workspaces";

export type PstdioClient = {
  account: AccountClient;
  assets: AssetsClient;
  activity: ResourceActivityClient;
  resourceChanges: ReturnType<typeof createResourceChangesClient>;
  resources: ResourceAnchorsClient;
  views: BoardViewsClient;
  projects: ProjectClient;
  filesystem: FilesystemClient;
  workspaces: WorkspaceClient;
  sessions: SessionClient;
  skills: SkillClient;
  agents: AgentClient;
  /** @deprecated Machine credentials and external automation retire in API 0.7. */
  automation: AutomationClient;
  /** @deprecated The project inbox retires in API 0.7. Use client.activity.publish for durable feedback. */
  notifications: NotificationsClient;
  nativeDocuments: NativeDocumentsClient;
  textEditing: TextEditingTransportClient;
  extensions: ExtensionClient;
  settings: SettingsClient;
  linkIcons: LinkIconsClient;
  sync: SyncClient;
  runtime: RuntimeClient;
};

export const createClient = (options: ClientOptions = {}): PstdioClient => {
  const request = createRequest(options);
  const streams = createSessionStreamTransport(request, options);
  return {
    account: createAccountClient(request),
    assets: createAssetsClient(request),
    resourceChanges: createResourceChangesClient(request),
    activity: createResourceActivityClient(request, streams),
    resources: createResourceAnchorsClient(request),
    views: createBoardViewsClient(request),
    projects: createProjectClient(request),
    filesystem: createFilesystemClient(request),
    workspaces: createWorkspaceClient(request, streams),
    sessions: createSessionClient(request, streams),
    skills: createSkillClient(request),
    agents: createAgentClient(request, options),
    automation: createAutomationClient(request),
    notifications: createNotificationsClient(request),
    nativeDocuments: createNativeDocumentsClient(request, streams),
    textEditing: createTextTransportClient(request, streams),
    extensions: createExtensionClient(request, streams),
    settings: createSettingsClient(request),
    linkIcons: createLinkIconsClient(request),
    sync: createSyncClient(options),
    runtime: createRuntimeClient(request),
  };
};
