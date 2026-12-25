import "@pstdio/ui/style.css";

import { ChakraProvider, psTheme } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, StrictMode, useState } from "react";

// Each settings view keeps one query cache for the lifetime of its root.
export function TicketSettings({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ChakraProvider value={psTheme}>{children}</ChakraProvider>
      </QueryClientProvider>
    </StrictMode>
  );
}
