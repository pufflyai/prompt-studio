import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { CommandParamsDialog } from "./command-params-dialog";

const ResourceOptionsExample = () => {
  const [resource, setResource] = useState<string | undefined>();
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", alignItems: "start" }}>
        {["first", "second"].map((id) => (
          <SdkButton key={id} data-size="sm" onClick={() => setResource(id)}>
            Open {id} instance
          </SdkButton>
        ))}
        <CommandParamsDialog
          request={
            resource
              ? {
                  label: "Choose template",
                  context: { resource: { type: "instance", id: resource, metadata: { instance: resource } } },
                  record: {
                    command: {
                      id: "run",
                      label: "Choose template",
                      params: {
                        instance: { type: "text", resolvedFrom: "resource", required: true },
                        template: {
                          type: "select",
                          required: true,
                          options: {
                            commandId: "templates",
                            valueField: "id",
                            labelField: "name",
                            params: { instance: { kind: "param-value", key: "instance" } },
                          },
                        },
                      },
                    },
                  },
                }
              : null
          }
          executeOptionCommand={async (_id, args) => [
            { id: `${args.instance}-template`, name: `Template for ${args.instance}` },
          ]}
          onClose={() => setResource(undefined)}
          onRun={async () => setResource(undefined)}
        />
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Commands/Command resource options",
  component: ResourceOptionsExample,
} satisfies CanvasMeta<typeof ResourceOptionsExample>;
export default meta;
export const HiddenResourceDependency: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-command-resource-options--hidden-resource-dependency",
};
