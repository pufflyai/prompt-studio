import "@pstdio/ui/style.css";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type ResourceRef,
} from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, ErrorBoundary, psTheme } from "@pstdio/ui";
import { type ComponentType, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { ticketPageCommand } from "../commands/ticket-page";
import type { BoardCommands } from "./ticket-board-client";
import type { TicketRequestsCommands } from "./use-ticket-review-requests";

type Commands = TicketRequestsCommands & BoardCommands & { "tickets.page": typeof ticketPageCommand };
export interface ReviewViewProps {
  client: ReturnType<typeof createWebviewClient<Commands>>;
  resource?: ResourceRef;
  t: ExtensionViewRenderContext["t"];
}

export function defineReviewView(Screen: ComponentType<ReviewViewProps>) {
  return defineExtensionView({
    render({ mount, host, propsStore, t }) {
      const root = createRoot(mount);
      const client = createWebviewClient<Commands>(host);
      const queries = client.queries;
      function ScopedScreen() {
        const scope = useWebviewScope(queries);
        const { resource } = useSyncExternalStore(propsStore.subscribe, propsStore.get);
        return (
          <ErrorBoundary key={JSON.stringify([scope, resource?.type, resource?.id])}>
            <Screen client={client} resource={resource} t={t} />
          </ErrorBoundary>
        );
      }
      root.render(
        <ChakraProvider value={psTheme}>
          <ScopedScreen />
        </ChakraProvider>,
      );
      return () => {
        root.unmount();
        queries.dispose();
      };
    },
  });
}
