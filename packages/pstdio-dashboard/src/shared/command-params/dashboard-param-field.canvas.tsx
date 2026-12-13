import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import {
  type ProjectTemplateAsset,
  projectTemplateAssetsQueryKey,
} from "@/modules/settings/data/template-provider-api";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbench } from "@/workbench/public/index";
import type { CommandParamEntry, CommandParamValue } from "@/workbench/public/react";
import { ResourceParamField } from "./resource-param-field";
import { TemplateParamField } from "./template-param-field";

const projectId = "project-1";
const workbench = createWorkbench();
selectDashboardProject(workbench, { id: projectId, name: "Prompt Studio" });
workbench.resources.registerProvider({
  id: "story.projects",
  kind: "project",
  list: () => [
    { resource: { type: "project", id: projectId, label: "Prompt Studio", icon: "Folder" } },
    { resource: { type: "project", id: "project-2", label: "Prompt Studio Docs", icon: "Folder" } },
  ],
});
workbench.resources.registerProvider({
  id: "story.workspaces",
  kind: "workspace",
  list: () => [
    {
      resource: {
        type: "workspace",
        id: "workspace-1",
        label: "PS-324_A1",
        icon: "GitBranch",
      },
      description: "bugfix/template-resource-dropdowns",
    },
    {
      resource: {
        type: "workspace",
        id: "workspace-2",
        label: "PS-323_A1",
        icon: "GitBranch",
      },
      description: "feature/extension-input",
    },
  ],
});
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } });
queryClient.setQueryData<ProjectTemplateAsset[]>(projectTemplateAssetsQueryKey(projectId), [
  {
    id: "ticket:bug-fix",
    projectId,
    name: "bug-fix",
    title: "Bug fix",
    templateType: "pstdio.planner.template-type.ticket",
    localType: "ticket",
    groupLabel: "Ticket",
    groupOrder: 10,
    commands: { list: "list", read: "read", save: "save", delete: "delete" },
  },
  {
    id: "ticket:proposal",
    projectId,
    name: "proposal",
    title: "Proposal",
    templateType: "pstdio.planner.template-type.ticket",
    localType: "ticket",
    groupLabel: "Ticket",
    groupOrder: 10,
    commands: { list: "list", read: "read", save: "save", delete: "delete" },
  },
]);
const templateEntry = {
  key: "template",
  type: "template",
  label: "Ticket template",
  required: false,
  templateType: "pstdio.planner.template-type.ticket",
} satisfies CommandParamEntry;
const workspaceEntry = {
  key: "workspace",
  type: "resource",
  label: "Workspace",
  required: false,
  resourceType: "workspace",
} satisfies CommandParamEntry;
const projectEntry = {
  key: "project",
  type: "resource",
  label: "Project",
  required: true,
  resourceType: "project",
} satisfies CommandParamEntry;
const DashboardParamFieldsPreview = (props: { untypedResource?: boolean }) => {
  // The sandboxed preview has no persistent browser session.
  if (window.origin === "null") Object.defineProperty(window, "localStorage", { value: undefined });
  const [project, setProject] = useState<CommandParamValue>("");
  const [template, setTemplate] = useState<CommandParamValue>("");
  const [workspace, setWorkspace] = useState<CommandParamValue>("");
  return (
    <QueryClientProvider client={queryClient}>
      <Dialog.Root open size="lg">
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Refine ticket</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body p="0">
              <Stack gap="0">
                <ResourceParamField
                  workbench={workbench}
                  entry={
                    props.untypedResource
                      ? { ...projectEntry, label: "Resource", resourceType: undefined }
                      : projectEntry
                  }
                  value={project}
                  disabled={false}
                  onChange={setProject}
                />
                <TemplateParamField
                  workbench={workbench}
                  entry={templateEntry}
                  value={template}
                  disabled={false}
                  onChange={setTemplate}
                />
                <ResourceParamField
                  workbench={workbench}
                  entry={workspaceEntry}
                  value={workspace}
                  disabled={false}
                  onChange={setWorkspace}
                />
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <Button size="sm" variant="ghost">
                Cancel
              </Button>
              <Button size="sm" variant="primary">
                Run
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </QueryClientProvider>
  );
};
const meta = {
  title: "Product/Commands/Project parameters",
  component: DashboardParamFieldsPreview,
  fullscreen: true,
} satisfies CanvasMeta<typeof DashboardParamFieldsPreview>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const TemplateAndResourceDropdowns: Story = {
  id: "commandparams-dashboardparamfields--template-and-resource-dropdowns",
};
export const MixedResourceChoices: Story = {
  id: "commandparams-dashboardparamfields--mixed-resource-choices",
  description: "Use the arrow keys to move the highlight through projects and workspaces.",
  args: { untypedResource: true },
};
