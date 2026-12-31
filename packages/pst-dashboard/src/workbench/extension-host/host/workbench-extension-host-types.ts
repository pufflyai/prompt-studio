import type { CommandExecuteRequest, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { NativeDocumentsClient, TextEditingTransportClient } from "@pstdio/sdk/client";
import type { QueryChangeEnvelope, ScopedQueryClient } from "@pstdio/sdk/extensions";
import type { ExtensionKeybindingRecord } from "pst-api-contracts";
import type {
  Disposable,
  MenuItem,
  MenuPath,
  ResourceKindContribution,
  ViewSettingsPanel,
  WorkbenchCommandExecutionContext,
  WorkbenchModuleContext,
  WorkbenchPanelRenderInput,
} from "../../model";
import type {
  CreateBridgeWebviewHostAdapters,
  CreateBridgeWebviewProps,
  CreateBridgeWebviewTheme,
} from "../bridge/bridge-webview-renderer";
import type {
  ExtensionWebviewArtifactCapabilities,
  ExtensionWebviewFileCapabilities,
} from "../bridge/webview-command-capabilities";
import type { ChatCommandTransport } from "../contributions/chat-renderer-contributions";
import type { WorkbenchExtensionDataTableRendererAdapter } from "../contributions/data-table-renderer-contributions";
import type {
  WorkbenchExtensionMenuRegistration,
  WorkbenchExtensionMenuSlotConfig,
  WorkbenchExtensionMenuWhenBuilder,
} from "../contributions/extension-contributions";
import type { RegisterWorkbenchExtensionFileRenderersInput } from "../contributions/file-renderer-contributions";
import type { WorkbenchExtensionKanbanRendererAdapter } from "../contributions/kanban-renderer-adapter";
import type { TerminalRendererOwners } from "../contributions/terminal-renderer-contributions";
import type { RegisterWorkbenchExtensionTreeRenderersInput } from "../contributions/tree-renderer-contributions";
import type { InternalWorkbenchExtensionMetadata } from "./internal-workbench-extension-metadata";
import type { WorkbenchExtensionRefreshEvent } from "./workbench-extension-refresh";

export interface WorkbenchExtensionHostMenuRegistration
  extends Omit<WorkbenchExtensionMenuRegistration, "menuItem" | "menuPath"> {
  menuItems: Array<{ menuItem: MenuItem; menuPath: MenuPath }>;
}

type SdkResourceChanges = import("@pstdio/sdk/client").PstdioClient["resourceChanges"];

export interface RegisterWorkbenchExtensionContributionsInput extends ChatCommandTransport {
  queries?: ScopedQueryClient;
  resourceChanges?: Omit<SdkResourceChanges, "forNavigationItem"> &
    Partial<Pick<SdkResourceChanges, "forNavigationItem">>;
  resourceActivity?: Omit<
    import("../../model/registries/resources/resource-activity").ResourceActivityBinding,
    "capabilities"
  >;
  /** Stable requested locale and fallback hierarchy for localized tab results. */
  presentationLocale?: string;
  terminalRendererOwners?: TerminalRendererOwners;
  createKeybindingWhenExpression?: (when: ExtensionKeybindingRecord["when"]) => string | undefined;
  createMenuWhenExpression?: WorkbenchExtensionMenuWhenBuilder;
  createNavigationWhenExpression?: (
    when: WorkbenchExtensionMetadata["navigationItems"][number]["when"],
    item: WorkbenchExtensionMetadata["navigationItems"][number],
  ) => string | undefined;
  createWebviewHostAdapters?: CreateBridgeWebviewHostAdapters;
  createWebviewProps?: CreateBridgeWebviewProps;
  createWebviewTheme?: CreateBridgeWebviewTheme;
  executeCommand(commandId: string, body: CommandExecuteRequest, signal?: AbortSignal): Promise<unknown> | unknown;
  kanbanAdapter?: WorkbenchExtensionKanbanRendererAdapter;
  dataTableAdapter?: WorkbenchExtensionDataTableRendererAdapter;
  nativeDocuments?: NativeDocumentsClient;
  textEditing?: TextEditingTransportClient;
  openWorkspaceMedia?: RegisterWorkbenchExtensionFileRenderersInput["openWorkspaceMedia"];
  createDocumentImageFiles?: RegisterWorkbenchExtensionFileRenderersInput["createDocumentImageFiles"];
  menuSlotsById?: ReadonlyMap<string, WorkbenchExtensionMenuSlotConfig>;
  menuTargetsById?: ReadonlyMap<string, WorkbenchExtensionMenuSlotConfig>;
  menuRegistrations?: readonly WorkbenchExtensionHostMenuRegistration[];
  metadata: WorkbenchExtensionMetadata;
  openHref?: (href: string) => unknown;
  prepareCommandArgs?(
    commandId: string,
    args: unknown,
    context?: WorkbenchCommandExecutionContext,
    onArgsChange?: (args: unknown) => void,
  ): Promise<unknown> | unknown;
  projectId: string;
  resolveRelatedResourceOpenings?: ResourceKindContribution["relatedOpenings"];
  resolveTreeNodeResource?: RegisterWorkbenchExtensionTreeRenderersInput["resolveNodeResource"];
  treeSources?: RegisterWorkbenchExtensionTreeRenderersInput["treeSources"];
  renderTreeNodeEndContent?: RegisterWorkbenchExtensionTreeRenderersInput["renderNodeEndContent"];
  renderWebview?(input: WorkbenchPanelRenderInput): unknown;
  renderDeclaredSettings?: (extensionId: string, keys: string[]) => unknown;
  harnessSettings?: (extensionId: string) => { id: string; title: string; render: () => unknown } | undefined;
  connectionSettings?: (extensionId: string) => { id: string; title: string; render: () => unknown } | undefined;
  registerSettingsPanel?: (panel: ViewSettingsPanel) => Disposable;
  settingsSectionId?: string;
  settingsSectionTitle?: string;
  /** Local command responses publish their refresh events before the host returns them. */
  publishesCommandRefreshEvents?: boolean;
  subscribeRefreshEvents?: (listener: (event: WorkbenchExtensionRefreshEvent) => void) => Disposable;
  subscribeRefreshReset?: (listener: (event?: QueryChangeEnvelope) => void) => Disposable;
  webviewArtifacts?: ExtensionWebviewArtifactCapabilities;
  webviewFiles?: ExtensionWebviewFileCapabilities;
  captureChatContext?: (
    workbench: import("../../model").WorkbenchCore,
    composer: string,
  ) => import("pst-api-contracts").WorkbenchOrigin | undefined;
  workbench: WorkbenchModuleContext;
}

export type InternalRegisterWorkbenchExtensionContributionsInput = Omit<
  RegisterWorkbenchExtensionContributionsInput,
  "metadata"
> & { metadata: InternalWorkbenchExtensionMetadata };
