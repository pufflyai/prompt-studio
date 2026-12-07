import { Dialog } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { WorkspaceProviderDescriptor } from "@pstdio/sdk/api";
import {
  ChatDeviceMenu,
  ChatInput,
  ChatWorkspaceHub,
  ChatWorkspaceMenu,
  createSerializedPromptState,
} from "@pstdio/ui/chat-ui";
import { HarnessModelMenu } from "@pstdio/ui/param-editor";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { selectDashboardProject } from "@/shared/app/project-context";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { workspaceProvidersQueryKey } from "@/shared/workspaces/workspace-providers";
import { createWorkbench } from "../../workbench/model";
import type {
  CommandParamEntry,
  CommandParamValue,
} from "../../workbench/shell/command-palette/command-palette-params";
import { WorkspaceParamField } from "./workspace-param-field";

const projectId = "project-1";
const workbench = createWorkbench();
selectDashboardProject(workbench, { id: projectId, name: "Prompt Studio" });
const providers: WorkspaceProviderDescriptor[] = [
  {
    id: "pstdio.worktree",
    label: "Git worktree",
    icon: "git-branch",
    description: "Create an isolated branch in the project repository.",
    params: {
      base: {
        type: "select",
        label: "Base branch",
        defaultValue: "main",
        required: true,
        options: ["main", "develop", "feature/documents"].map((value) => ({
          label: value,
          value,
          icon: "git-commit-horizontal",
        })),
      },
    },
  },
  {
    id: "cloud.environment",
    label: "Remote environment",
    icon: "rocket",
    description: "The provider supplies its files. Local files are not uploaded or synchronized.",
    params: { image: { type: "text", label: "Environment image", required: true } },
  },
];
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } });
queryClient.setQueryData(workspaceProvidersQueryKey(projectId), providers);
interface WorkspaceParamPreviewProps {
  providerIds?: string[];
}
const WorkspaceParamPreview = (props: WorkspaceParamPreviewProps) => {
  const { providerIds } = props;
  const [value, setValue] = useState<CommandParamValue>("");
  const entry = {
    key: "workspace",
    type: "workspace",
    label: "Workspace",
    required: false,
    providers: providerIds,
  } satisfies CommandParamEntry;
  return (
    <QueryClientProvider client={queryClient}>
      <Dialog.Root open size="lg">
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Run attempt</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                <WorkspaceParamField
                  workbench={workbench}
                  entry={entry}
                  value={value}
                  disabled={false}
                  onChange={setValue}
                  onUpdateValue={setValue}
                />
                <p
                  data-testid="workspace-param-value"
                  className="dashboard-text-caption"
                  style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}
                >
                  {String(value)}
                </p>
              </div>
            </Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </QueryClientProvider>
  );
};
const meta = {
  title: "UI V1/Product/Commands/Workspace parameters",
  component: WorkspaceParamPreview,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkspaceParamPreview>;
export default meta;
type Story = CanvasFrame<typeof meta>;
// The dialog opens without a choice; the field commits the first type and its defaults.
export const AllWorkspaceTypes: Story = {
  id: "commandparams-workspaceparamfield--all-workspace-types",
};
export const GitWorktreeOnly: Story = {
  id: "commandparams-workspaceparamfield--git-worktree-only",
  args: { providerIds: ["pstdio.worktree"] },
};
export const NoMatchingType: Story = {
  id: "commandparams-workspaceparamfield--no-matching-type",
  args: { providerIds: ["acme.missing"] },
};

const CustomHarnessIcon = () => (
  <ExtensionIcon name="data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIwIDAgMTYgMTYiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHBhdGggZD0iTTIgMmwxMiA2LTEyIDZ6IiBmaWxsPSJjdXJyZW50Q29sb3IiLz48L3N2Zz4=" />
);
// Existing-workspace selection only; global provider creation remains in WorkspaceParamField above.
export const ComposerWorkspace = () => {
  const [workspaceId, setWorkspaceId] = useState("main");
  const [saved, setSaved] = useState(false);
  return (
    <QueryClientProvider client={queryClient}>
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <ChatWorkspaceHub
          additions={0}
          deletions={0}
          workspaceControl={
            <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
              <ChatDeviceMenu devices={[{ id: "", name: "This device", current: true }]} selectedDeviceId="" />
              <ChatWorkspaceMenu
                workspaces={[
                  { id: "main", title: "Main", shorthand: "MAIN", branch: "main" },
                  { id: "docs", title: "Documentation", shorthand: "DOCS", branch: "docs" },
                ]}
                selectedWorkspaceId={workspaceId}
                selectedWorkspaceLabel={workspaceId === "main" ? "Main" : "Documentation"}
                onSelectWorkspace={setWorkspaceId}
                isDisabled={saved}
                onOpenWorkspace={saved ? () => {} : undefined}
              />
            </div>
          }
        />
        <SdkButton data-size="xs" onClick={() => setSaved(true)}>
          View saved session
        </SdkButton>
        <ChatInput
          defaultState={createSerializedPromptState("Keep this draft")}
          actions={
            <HarnessModelMenu
              agentOptions={[{ value: "custom", label: "External harness", icon: CustomHarnessIcon }]}
              selectedAgent="custom"
              onSelectAgent={() => {}}
              modelOptions={[{ value: "model", label: "Saved model" }]}
              selectedModel="model"
              onSelectModel={() => {}}
              size="xs"
            />
          }
        />
      </div>
    </QueryClientProvider>
  );
};
