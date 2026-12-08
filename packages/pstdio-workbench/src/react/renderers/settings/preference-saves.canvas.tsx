import type { CanvasMeta } from "@pstdio/canvas";
import { PreferenceSavePreview } from "pstdio-dashboard/workbench-source/renderers/settings/preference-save-preview.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";

const themeStorage = { getItem: () => null, setItem: () => {} };
export default {
  title: "Product/Workbench/Settings/Preference saves",
  component: PreferenceSavePreview,
  description:
    "PS-157: existing SettingsActions keep a visible draft while saving, show a failed save beside its recovery control, and preserve the draft when another source changes the accepted value.",
  decorators: [
    (Frame, { theme }) => (
      <WorkbenchThemeProvider defaultThemePreference={theme.id} themePreferences={[theme]} themeStorage={themeStorage}>
        <Frame />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof PreferenceSavePreview>;
export const Saves = {};
