// Mount the execution plan with the host's shared UI and dispose it when the view closes.
import "@pstdio/ui/style.css";

import { createWebviewQueryClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Activity, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { PlanRoot } from "./plan-root";

function Timeline(props: ComponentProps<typeof PlanRoot>) {
  const { host, t } = props;
  const visible = useWebviewVisibility();
  return (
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
        <Activity mode={visible ? "visible" : "hidden"}>
          <PlanRoot host={host} t={t} />
        </Activity>
      </div>
    </ChakraProvider>
  );
}

export default defineExtensionView({
  render({ mount, host, t }) {
    const root = createRoot(mount);
    root.render(<Timeline host={host} t={t} />);

    return () => {
      root.unmount();
      createWebviewQueryClient(host).dispose();
    };
  },
});
