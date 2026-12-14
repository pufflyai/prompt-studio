import "@pstdio/ui/style.css";
import { defineExtensionView } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Flag } from "lucide-react";
import { createRoot } from "react-dom/client";
import { StatusWidget } from "../webview/status-widget";

export default defineExtensionView({
  render({ mount, t }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <StatusWidget icon={<Flag size="1em" />} label={t("flags.indicator", "Flags")} />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
