import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { useEffect, useState } from "react";
import { getBridgeWebviewHostEventPublisher } from "../../extension-host/bridge/bridge-webview-renderer";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";
import { createWorkbenchSettingsModule, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "./settings-module";

interface EventControlProps {
  title: string;
  events: HostEventPublisher;
}
const EventControl = (props: EventControlProps) => {
  const { title, events } = props;
  const [received, setReceived] = useState(0);
  useEffect(() => {
    events.bind(() => setReceived((count) => count + 1));
    return () => events.unbind();
  }, [events]);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <p>{`${title} received ${received}`}</p>
      <SdkButton data-size="sm" onClick={() => events.emit({ scope: "performance.read", payload: null })}>
        Send to {title}
      </SdkButton>
    </div>
  );
};
const EmbeddedSettingsStory = () => {
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const settings = workbench.registerModule(createWorkbenchSettingsModule());
    const controls = workbench.registerModule({
      id: "preview.settings.embedded",
      activate(ctx) {
        const children = ["First", "Second"].map((title) => {
          ctx.views.registerView({
            id: title,
            title,
            body: {
              kind: "react",
              render: (input) => (
                <EventControl
                  title={title}
                  events={getBridgeWebviewHostEventPublisher(input.workbench, input.instance)}
                />
              ),
            },
          });
          return ctx.settings.registerPanel({
            id: title,
            title,
            kind: "view",
            viewId: title,
            parentPanelId: "controls",
            scope: "global",
          });
        });
        ctx.views.registerView({
          id: "controls",
          title: "Embedded controls",
          body: {
            kind: "react",
            render: () => (
              <SdkButton data-size="sm" onClick={() => children[0]!.dispose()}>
                Remove First
              </SdkButton>
            ),
          },
        });
        ctx.settings.registerPanel({
          id: "controls",
          title: "Embedded controls",
          kind: "view",
          viewId: "controls",
          scope: "global",
        });
      },
    });
    void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID);
    return () => {
      controls.dispose();
      settings.dispose();
    };
  }, [workbench]);
  return <Workbench workbench={workbench} />;
};
const meta = {
  title: "UI V1/Product/Workbench/Settings/Embedded settings",
  component: EmbeddedSettingsStory,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <div style={{ height: "100vh" }}>
          <Story />
        </div>
      </WorkbenchThemeProvider>
    ),
  ],
  fullscreen: true,
} satisfies CanvasMeta<typeof EmbeddedSettingsStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const IndependentEventsAndDisposal: Story = {
  id: "pstdio-workbench-reference-core-api-embedded-settings--independent-events-and-disposal",
};
