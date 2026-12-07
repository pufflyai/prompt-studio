import "@pstdio/ui/style.css";

import { defineExtensionView } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import { type PreviewProps, PreviewRoot } from "./preview";

export default defineExtensionView<PreviewProps>({
  render({ mount, host, propsStore }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <div
          style={{
            height: "100dvh",
            width: "100%",
            minHeight: 0,
            minWidth: 0,
            overflow: "hidden",
            backgroundColor: "var(--ui-background)",
            color: "var(--ui-foreground)",
          }}
        >
          <PreviewRoot host={host} propsStore={propsStore} />
        </div>
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
