import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../workbench/shell/theme/workbench-theme-provider";
import { DesktopQuitConfirmationDialog } from "./desktop-quit-confirmation";

const meta = {
  title: "UI V1/Product/Desktop/Quit confirmation",
  component: DesktopQuitConfirmationDialog,
  fullscreen: true,
  args: {
    activity: {
      sessions: [{ id: "session-one", label: "Improve the quit warning" }],
      terminals: [{ id: "terminal-one", label: "Desktop tests" }],
      jobs: [
        { id: "job-one", label: "Check merged pull requests", description: "Prompt Studio" },
        { id: "job-two", label: "Auto build", description: "Website" },
      ],
    },
    onKeepOpen: () => {},
    onQuit: () => {},
  },
} satisfies CanvasMeta<typeof DesktopQuitConfirmationDialog>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Light: Story = {
  id: "desktop-quitconfirmation--light",
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider key="pstdio-light" initialThemePreference="pstdio-light">
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
};
export const Dark: Story = {
  id: "desktop-quitconfirmation--dark",
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider key="pstdio-dark" initialThemePreference="pstdio-dark">
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
};
export const OneTerminal: Story = {
  id: "desktop-quitconfirmation--one-terminal",
  args: { activity: { sessions: [], terminals: [{ id: "terminal-one", label: "sleep 300" }], jobs: [] } },
  decorators: Light.decorators,
};
export const LongContent: Story = {
  id: "desktop-quitconfirmation--long-content",
  decorators: Light.decorators,
  args: {
    activity: {
      sessions: Array.from({ length: 30 }, (_, index) => ({
        id: `session-${index}`,
        label: `Session ${index + 1}: ${"LongProjectAndTaskNameWithoutBreaks".repeat(7)}`,
      })),
      terminals: Array.from({ length: 20 }, (_, index) => ({
        id: `terminal-${index}`,
        label: `Terminal ${index + 1}`,
      })),
      jobs: [{ id: "background-check", label: "Check merged pull requests", description: "Prompt Studio" }],
    },
  },
};

export const PendingDesktopQuit: Story = {
  id: "desktop-quitconfirmation--pending",
  args: { pending: "quit" },
  decorators: Light.decorators,
};

export const ConfirmQuit: Story = {
  decorators: Dark.decorators,
  render: function QuitPreview(args) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Quit Prompt Studio</Button>
        <DesktopQuitConfirmationDialog
          {...args}
          activity={open ? args.activity : null}
          onKeepOpen={() => setOpen(false)}
        />
      </>
    );
  },
};
