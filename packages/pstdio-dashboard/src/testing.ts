/** Dashboard and Workbench entry points for cross-package conformance tests. */
export { createAccountQuerySources } from "./shared/extensions/account-query-sources";
export {
  createExtensionWebviewHostCapabilities,
  createWebviewCommandQueryAdapter,
  createWebviewServiceQueryAdapter,
  createWorkbenchWebviewHostAdapters,
  type ExtensionWebviewHostAdapters,
} from "./workbench/public/extensions";
export { createNativeDocumentSession, createWorkbench, type WorkbenchCore } from "./workbench/public/index";
