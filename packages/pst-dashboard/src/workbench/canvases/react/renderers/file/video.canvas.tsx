import { Box, Button, Flex, Spinner } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { EmptyState } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { VideoPreview } from "../../../../renderers/file/video-preview";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

// Record a local sample so the controls work offline without a committed movie.
const VideoExample = () => {
  const [sample, setSample] = useState<string | null>();
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState("Recording");
  useEffect(() => {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported("video/mp4")) {
      setSample(null);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext("2d")!;
    const stream = canvas.captureStream(24);
    const recorder = new MediaRecorder(stream, { mimeType: "video/mp4" });
    let url: string | undefined;
    recorder.ondataavailable = ({ data }) => {
      url = URL.createObjectURL(data);
      setSample(url);
    };
    recorder.start();
    let frame = 0;
    const timer = setInterval(() => {
      context.fillStyle = "#182640";
      context.fillRect(0, 0, 640, 360);
      context.fillStyle = "#87ddcb";
      context.beginPath();
      context.arc(80 + frame * 10, 180, 40, 0, Math.PI * 2);
      context.fill();
      if (++frame === 49) {
        clearInterval(timer);
        recorder.stop();
        for (const track of stream.getTracks()) track.stop();
      }
    }, 42);
    return () => {
      clearInterval(timer);
      recorder.ondataavailable = null;
      for (const track of stream.getTracks()) track.stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, []);
  const unavailable = sample === null && mode !== "Unplayable";
  return (
    <Flex direction="column" gap="md" h="480px" p="md">
      <Flex gap="sm">
        {["Recording", "Seeking · 240 MB (simulated)", "Unplayable"].map((label) => (
          <Button key={label} size="sm" variant={mode === label ? "solid" : "outline"} onClick={() => setMode(label)}>
            {label}
          </Button>
        ))}
      </Flex>
      <Box flex="1" minH="0">
        {unavailable && (
          <EmptyState
            title="This browser can’t record the MP4 sample."
            description="Choose Unplayable to see the player error."
          />
        )}
        {!unavailable && (sample !== undefined || mode === "Unplayable") && (
          <VideoPreview
            key={`${mode}-${attempt}`}
            title="demo.mp4"
            src={mode === "Unplayable" ? undefined : (sample ?? undefined)}
            seeking={mode.startsWith("Seeking")}
            onRetry={() => {
              setMode("Recording");
              setAttempt((value) => value + 1);
            }}
          />
        )}
        {sample === undefined && mode !== "Unplayable" && <Spinner />}
      </Box>
    </Flex>
  );
};

const meta = {
  title: "Product/Workbench/File editor/Video",
  component: VideoExample,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof VideoExample>;
export default meta;
export const Video: CanvasFrame<typeof meta> = {
  id: "pst-workbench-file-editor-video--video",
  description:
    "Scrub the Recording timeline to seek through a real MP4. The simulated large-file state keeps the loading indicator visible for inspection.",
};
