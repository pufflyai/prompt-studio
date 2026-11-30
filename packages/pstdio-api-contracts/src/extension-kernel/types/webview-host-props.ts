import type { PageLocation, PageParams, ViewLocation } from "./pages";
import type { ResourceRef } from "./resources";
import type { WebviewCommandQuerySeed } from "./webview-command-query";
import type {
  WebviewAccountQuery,
  WebviewPerformanceQuery,
  WebviewPreferenceQuery,
  WebviewServiceQuerySeeds,
} from "./webview-service-query";

type StatusBarResource = Pick<ResourceRef, "id" | "type" | "extensionId" | "projectId">;

export interface StatusBarContext {
  modeId?: string;
  /** The routed Main page, even when a different panel has focus. */
  page?: { page: PageLocation["page"]; resource?: StatusBarResource };
  /** The active content tab or standalone view. */
  activeView?: {
    viewId: string;
    instanceId: string;
    region: "main" | "side" | "secondary";
    page?: PageLocation["page"];
    resource?: StatusBarResource;
  };
}

export interface WebviewHostProps {
  /** Current workbench location for a status-bar widget and its popover. */
  statusBarContext?: StatusBarContext;
  projectId?: string;
  /** Cache authorization boundary; no credentials are exposed. */
  queryScope?: { runtimeId: string; accountId?: string; accountOrigin?: string };
  /** Accepted finite-query values for this authorized source; never values from another frame owner. */
  commandQueries?: { owner: string; values: readonly WebviewCommandQuerySeed[] };
  /** Retained service projections are seeded independently of placement and project command owners. */
  serviceQueries?: {
    preferences?: WebviewServiceQuerySeeds<WebviewPreferenceQuery>;
    account?: WebviewServiceQuerySeeds<WebviewAccountQuery>;
    performance?: WebviewServiceQuerySeeds<WebviewPerformanceQuery>;
  };
  /** Present only when this view is hosted in a modal dialog. */
  presentation?: "dialog";
  themePreference: string;
  locale: string;
  resource?: ResourceRef;
  viewLocation?: ViewLocation;
  pageLocation?: PageLocation;
  pageParams: PageParams;
  translations: {
    locale: string;
    defaultLocale: string;
    bundle: Record<string, string>;
    defaultBundle: Record<string, string>;
  };
  /** @deprecated Subscribe through client.events or useCommandQuery.refreshOn. */
  lastCommand?: unknown;
}
