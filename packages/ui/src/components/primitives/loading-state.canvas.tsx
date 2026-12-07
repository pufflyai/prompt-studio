import { Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { LoadingState, type LoadingStateProps } from "@/components/primitives/loading-state";
import { LogoLoader } from "@/components/primitives/logo-loader";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";

const meta: CanvasMeta<typeof LoadingState> = {
  title: "UI V1/Design system/Components/Feedback/Loading state",
  component: LoadingState,
};
export default {
  title: "UI V1/Design system/Components/Feedback/Loading state",
  description:
    "Page, panel and dialog loading: the animated logo centered in an empty state, muted. Inline progress in rows and buttons keeps the small spinner.",
  fullscreen: true,
};

const Panel = {
  render: (args: LoadingStateProps) => (
    <div
      style={{
        display: "flex",
        height: "360px",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--ui-border)",
        background: "var(--ui-background)",
      }}
    >
      <LoadingState {...args} />
    </div>
  ),
};
const WithText = {
  args: { title: "Starting Prompt Studio", description: "Preparing the workspace and extensions." },
  render: (args: LoadingStateProps) => (
    <div
      style={{
        display: "flex",
        height: "360px",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--ui-border)",
        background: "var(--ui-background)",
      }}
    >
      <LoadingState {...args} />
    </div>
  ),
};
const Sizes = () => (
  <div
    className="pstdio-row"
    style={{
      gap: "var(--pstdio-space-3xl)",
      alignItems: "end",
      padding: "var(--pstdio-space-2xl)",
      background: "var(--ui-background)",
    }}
  >
    {["6", "8", "10", "12", "16"].map((size) => (
      <div className="pstdio-stack" key={size} style={{ alignItems: "center", gap: "var(--pstdio-space-md)" }}>
        <LogoLoader width={Number(size) * 4} />
        <Text textStyle="label/XS/regular" color="fg.muted">
          {size}
        </Text>
      </div>
    ))}
  </div>
);

const Examples = createCanvasExampleNavigator(meta, { Panel, WithText, Sizes });
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Default };
