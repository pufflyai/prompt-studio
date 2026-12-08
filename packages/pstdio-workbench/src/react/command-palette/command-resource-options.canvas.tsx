import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { CommandParamsDialog } from "pstdio-dashboard/workbench-source/shell/command-palette/command-params-dialog.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { useState } from "react";

const ResourceOptionsExample = () => {
  const [resource, setResource] = useState<string | undefined>();
  return (
    <WorkbenchThemeProvider>
      <Stack align="start">
        {["first", "second"].map((id) => (
          <Button key={id} size="sm" onClick={() => setResource(id)}>
            Open {id} instance
          </Button>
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
      </Stack>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "Product/Workbench/Commands/Command resource options",
  component: ResourceOptionsExample,
} satisfies CanvasMeta<typeof ResourceOptionsExample>;
export default meta;
export const HiddenResourceDependency: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-command-resource-options--hidden-resource-dependency",
};
