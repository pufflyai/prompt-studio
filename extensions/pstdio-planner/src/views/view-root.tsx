import "@pstdio/ui/style.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PlannerGuestTheme } from "../planner-guest-theme";

// Each extension panel mounts as its own React root, so it gets its own query
// client. Wraps the common providers shared by every tickets webview.
export const renderTicketRoot = (mount: HTMLElement, children: ReactNode) => {
  const queryClient = new QueryClient();
  const root = createRoot(mount);
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <PlannerGuestTheme>{children}</PlannerGuestTheme>
      </QueryClientProvider>
    </StrictMode>,
  );
  return () => root.unmount();
};
