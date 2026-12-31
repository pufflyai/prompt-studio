import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { RecoveryActionFeedback } from "./desktop-recovery-feedback.examples";
import { DesktopStartupProgress } from "./desktop-starting-state";

const meta = {
  title: "Product/Desktop/Startup and recovery",
  component: DesktopStartupProgress,
  args: { phase: "database", copyDiagnostics: async () => {} },
} satisfies CanvasMeta<typeof DesktopStartupProgress>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const PreparingData: Story = {
  id: "patterns-desktop-startup-progress--preparing-data",
};
export const BackingUpPreviousData: Story = {
  id: "patterns-desktop-startup-progress--backing-up-previous-data",
  args: { phase: "retiring" },
};
export const UpdatingLocalData: Story = {
  args: { phase: "migrations" },
};
export const UpdateTakingLonger: Story = {
  args: { phase: "migrations", takingLonger: true },
};
export const BackupTakingLonger: Story = {
  id: "patterns-desktop-startup-progress--backup-taking-longer",
  args: { phase: "retiring", takingLonger: true },
};
export const LoadingTools: Story = {
  id: "patterns-desktop-startup-progress--loading-tools",
  args: { phase: "extensions" },
};
export const TakingLonger: Story = {
  id: "patterns-desktop-startup-progress--taking-longer",
  args: { phase: "database", takingLonger: true },
  description: "The empty state shows the current startup phase and offers Copy diagnostics while startup continues.",
};
export const WaitingWithoutProgress: Story = {
  args: { phase: "database", takingLonger: true, waitingWithoutProgress: true },
};

export const DesktopRecoveryActions = { name: "Desktop recovery actions", render: () => <RecoveryActionFeedback /> };
