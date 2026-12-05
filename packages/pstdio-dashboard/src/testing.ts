/** Host service authorities used by cross-package conformance checks. */
export { createAccountQuerySources } from "./shared/extensions/account-query-sources";
export type { ExtensionWebviewHostAdapters } from "./workbench/extension-host/bridge/extension-webview-host-adapters";
export { createExtensionWebviewHostCapabilities } from "./workbench/extension-host/bridge/extension-webview-host-capabilities";
export { createWebviewCommandQueryAdapter } from "./workbench/extension-host/bridge/webview-command-queries";
export { createWorkbenchWebviewHostAdapters } from "./workbench/extension-host/bridge/webview-host-capabilities";
export { createWebviewServiceQueryAdapter } from "./workbench/extension-host/bridge/webview-service-queries";
export type { TreeViewSection, WorkbenchCore } from "./workbench/model";
export { createWorkbench } from "./workbench/model";
export { createNativeDocumentSession } from "./workbench/model/native-documents/native-document-session";
