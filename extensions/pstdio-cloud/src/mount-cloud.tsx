import "./cloud.css";
import { createWebviewClient, defineExtensionView, type WebviewHostProps } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Activity, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "./button";
import { CloudContext } from "./cloud-context";
import { CloudDetails } from "./cloud-details";
import { CloudLabel } from "./cloud-label";
import { CloudSettings } from "./cloud-settings";
import type { cloudCommands } from "./project-state";
import { useCloud } from "./use-cloud";

const Status = (props: { projectId?: string }) => {
  const { projectId } = props;
  const { data, online, error } = useCloud(projectId, false);
  return (
    <Button variant="ghost-static" size="xs" tabIndex={-1} style={{ height: "100dvh" }} data-testid="cloud-status-item">
      <CloudLabel data={data} online={online} error={error} />
    </Button>
  );
};

export const cloudView = (screen: "status" | "details" | "settings") =>
  defineExtensionView<WebviewHostProps>({
    render(context) {
      const client = createWebviewClient<typeof cloudCommands>(context.host);
      const App = () => {
        const { projectId } = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get);
        const visible = useWebviewVisibility();
        let content = <Status key={projectId} projectId={projectId} />;
        if (screen === "details") content = <CloudDetails key={projectId} projectId={projectId} />;
        if (screen === "settings") content = <CloudSettings key={projectId} projectId={projectId} />;
        return (
          <CloudContext value={{ client, t: context.t }}>
            <div className="cloud-view">
              <Activity mode={visible ? "visible" : "hidden"}>{content}</Activity>
            </div>
          </CloudContext>
        );
      };
      const root = createRoot(context.mount);
      root.render(<App />);
      return () => {
        root.unmount();
        client.queries.dispose();
      };
    },
  });
