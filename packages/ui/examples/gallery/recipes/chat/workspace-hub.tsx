import { Button, IconButton, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ArrowUpRight, ChevronDown, GitBranch } from "lucide-react";
import { ChatWorkspaceHub } from "@/components/chat-ui/components/workspace-hub";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof ChatWorkspaceHub> = {
  component: ChatWorkspaceHub,
};
type Story = CanvasFrame<typeof ChatWorkspaceHub>;
const workspaceControl = (
  <Button size="xs" variant="ghost" px="2xs">
    <GitBranch size={14} />
    <Text textStyle="label/XS/medium" color="fg" ml="2xs">
      main
    </Text>
    <ChevronDown size={14} />
  </Button>
);
const openWorkspaceAction = (
  <IconButton size="xs" variant="ghost" aria-label="Open workspace">
    <ArrowUpRight size={14} />
  </IconButton>
);
export const Default: Story = {
  id: "patterns-chat-workspace-hub--default",
  args: {
    workspaceControl,
    additions: 83,
    deletions: 9,
    action: openWorkspaceAction,
  },
};
export const WithChanges: Story = {
  id: "patterns-chat-workspace-hub--with-changes",
  args: {
    workspaceControl,
    additions: 148,
    deletions: 37,
    action: openWorkspaceAction,
  },
};
export const NoChanges: Story = {
  id: "patterns-chat-workspace-hub--no-changes",
  args: {
    workspaceControl,
    additions: 0,
    deletions: 0,
    action: openWorkspaceAction,
  },
};
export const SettingUp: Story = {
  id: "patterns-chat-workspace-hub--setting-up",
  args: {
    workspaceControl,
    additions: 0,
    deletions: 0,
    status: "loading",
    statusLabel: "Setting up workspace — installing dependencies",
    action: openWorkspaceAction,
  },
};
export const SetupFailed: Story = {
  id: "patterns-chat-workspace-hub--setup-failed",
  args: {
    workspaceControl,
    additions: 0,
    deletions: 0,
    status: "error",
    statusLabel: "Setup failed — bun install could not resolve dependencies",
    action: openWorkspaceAction,
  },
};

export const WorkspaceHubExamples = createExamples(meta, { Default, WithChanges, NoChanges, SettingUp, SetupFailed });
