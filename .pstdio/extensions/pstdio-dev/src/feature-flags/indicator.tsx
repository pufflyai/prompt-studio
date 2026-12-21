import "@pstdio/ui/style.css";
import { defineExtensionView } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Wrench } from "lucide-react";
import { createRoot } from "react-dom/client";
import { StatusWidget } from "../webview/status-widget";

export default defineExtensionView({
  render({ mount, t }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <StatusWidget icon={<Wrench size="1em" />} label={t("devTools.title", "Dev tools")} />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
