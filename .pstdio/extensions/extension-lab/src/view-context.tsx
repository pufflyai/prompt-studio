import type {
  ExtensionViewRenderContext,
  GuestHost,
  NavigationTarget,
  PageLocation,
  PageParams,
  ResourceRef,
  WebviewPageClient,
} from "@pstdio/sdk/extensions";
import { createContext, useContext, useSyncExternalStore } from "react";

export interface ExampleProps {
  projectId?: string;
  resource?: ResourceRef;
  pageLocation?: PageLocation;
  pageParams?: PageParams;
}
export interface ExampleHost {
  navigate(target: NavigationTarget): Promise<unknown>;
  bridge: GuestHost;
  page: WebviewPageClient;
}
export interface ExampleViewInput {
  t?: ExtensionViewRenderContext<ExampleProps>["t"];
  host: ExampleHost;
  projectId?: string;
  resource?: ResourceRef;
}
export const ViewContext = createContext<ExampleViewInput | null>(null);
export const useExampleView = () => {
  const context = useContext(ViewContext);
  if (!context) throw new Error("Example view context is missing");
  return context;
};
export const pageSelection = (host: ExampleHost) => {
  const value = host.page.params().selection;
  return typeof value === "string" ? value : undefined;
};
export const usePageSelection = (host: ExampleHost) =>
  useSyncExternalStore(
    host.page.subscribe,
    () => pageSelection(host),
    () => pageSelection(host),
  );
