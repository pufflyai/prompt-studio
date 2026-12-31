import { Button, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { AttachedMenu, ResizableSplitLayout, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { DEFAULT_SUITES, PLATFORMS } from "../benchmarks/platforms";
import { StartupTimeline as StartupTimelinePreview } from "../startup/startup.examples";
import { StorageReportView as StorageReportViewPreview } from "../storage/storage.examples";
import { storyRefs, storyRuns } from "../webview/story-runs";
import { RunForm, type RunRequest } from "./run-form";
import { RunList } from "./run-list";

interface RunsStoryProps {
  error?: string;
}
const RunsStory = (props: RunsStoryProps) => {
  const [request, setRequest] = useState<RunRequest>({
    commits: ["pstdio@0.45.0", "pstdio@0.43.0"],
    suites: DEFAULT_SUITES,
    platforms: PLATFORMS.map((platform) => platform.id),
  });
  const [collapsed, setCollapsed] = useState(false);
  return (
    <ResizableSplitLayout
      h="100dvh"
      resizableSide="right"
      collapsed={collapsed}
      collapsible
      defaultSizePx={280}
      minSizePx={144}
      maxSizePx={320}
      contentMinSizePx={320}
      resizeLabel="Resize New run menu"
      onCollapsedChange={setCollapsed}
      contentPanel={
        <Stack p="lg" minW="0">
          {collapsed ? (
            <Button alignSelf="end" onClick={() => setCollapsed(false)}>
              New run
            </Button>
          ) : null}
          <RunList runs={storyRuns} onCancel={() => {}} onOpen={() => {}} />
        </Stack>
      }
      resizablePanel={
        <AttachedMenu>
          <ScrollArea h="full">
            <Stack p="lg">
              <RunForm
                value={request}
                refs={storyRefs}
                pending={false}
                error={props.error}
                onChange={setRequest}
                onStart={() => {}}
              />
            </Stack>
          </ScrollArea>
        </AttachedMenu>
      }
    />
  );
};
const meta: CanvasMeta<typeof RunsStory> = {
  title: "Extensions/Prompt Studio Dev/Diagnostics",
  component: RunsStory,
  fullscreen: true,
  description:
    "Open the commit input to see every tag; pstdio@0.45.0 is Measured and not run again. All eight workloads are selected on Linux x64, Apple Silicon Mac and Windows x64.",
};
export default meta;
type Story = CanvasFrame<typeof RunsStory>;
export const Runs: Story = {
  id: "extensions-prompt-studio-dev-benchmark-runs--runs",
};
export const GitHubSignedOut: Story = {
  id: "extensions-prompt-studio-dev-benchmark-runs--git-hub-signed-out",
  args: { error: "GitHub CLI is not available or not signed in. Install gh and run `gh auth login` in this project." },
};

export const StartupTimeline = { name: "Startup timeline", fullscreen: true, render: () => <StartupTimelinePreview /> };

export const StorageReportView = {
  name: "Storage report view",
  fullscreen: true,
  render: () => <StorageReportViewPreview />,
};
