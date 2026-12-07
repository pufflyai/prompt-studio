import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { defaultThemePreferences, type ThemePreferenceOption, useThemePreference } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { Workbench } from "../shell/workbench/workbench";
import { createHostTerminalWorkbench } from "./host-terminal-story";

const workbench = createHostTerminalWorkbench();
const themes: ThemePreferenceOption[] = [
  {
    id: "terminal-story.kiln",
    mode: "dark",
    tokens: { "colors.bg": "#25272b", "colors.fg": "#e7e9ec" },
  },
  {
    id: "terminal-story.dark-paper",
    mode: "light",
    tokens: {
      "colors.bg": "#fdf6e3",
      "colors.fg": "#657b83",
      "colors.vscode.terminal.background": "#eee8d5",
      "colors.vscode.terminal.foreground": "#586e75",
      "colors.vscode.terminal.ansiRed": "#dc322f",
    },
  },
];
const ThemeControls = () => {
  const { setThemePreference, previewThemePreference } = useThemePreference();
  return (
    <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-md)" }}>
      <SdkButton data-size="xs" onClick={() => setThemePreference(themes[1].id)}>
        Paper
      </SdkButton>
      <SdkButton data-size="xs" onClick={() => previewThemePreference(themes[0].id)}>
        Preview Kiln
      </SdkButton>
      <SdkButton data-size="xs" onClick={() => previewThemePreference(null)}>
        End preview
      </SdkButton>
      <SdkButton data-size="xs" onClick={() => setThemePreference("pstdio-dark")}>
        Default dark
      </SdkButton>
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Reference/Host terminal themes",
  fullscreen: true,
  render: () => (
    <WorkbenchThemeProvider
      initialThemePreference={themes[0].id}
      themePreferences={[...defaultThemePreferences, ...themes]}
    >
      <div className="dashboard-stack" style={{ gap: 0, height: "100dvh", minHeight: 0 }}>
        <ThemeControls />
        <div style={{ flex: "1", minHeight: 0 }}>
          <Workbench workbench={workbench} />
        </div>
      </div>
    </WorkbenchThemeProvider>
  ),
} satisfies CanvasMeta;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ThemeChangesKeepSession: Story = {
  id: "pstdio-workbench-reference-host-terminal-themes--theme-changes-keep-session",
};
