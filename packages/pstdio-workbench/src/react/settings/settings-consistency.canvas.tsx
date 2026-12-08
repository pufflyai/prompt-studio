import type { CanvasMeta } from "@pstdio/canvas";
import { SettingsPreview } from "pstdio-dashboard/workbench-source/shell/settings/settings-preview.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";

const themeStorage = { getItem: () => null, setItem: () => {} };
export default {
  title: "Product/Workbench/Settings/Consistent settings",
  component: SettingsPreview,
  fullscreen: true,
  description:
    "Production settings shell with a standard md gap between navigation groups, fixed-height header with Reset/Save icon buttons shown only for unsaved edits, leave warning and skeletons. Preview values stay in local state.",
  decorators: [
    (Frame, { theme }) => (
      <WorkbenchThemeProvider defaultThemePreference={theme.id} themePreferences={[theme]} themeStorage={themeStorage}>
        <Frame />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof SettingsPreview>;
export const Settings = {
  description:
    "Open Project → Danger zone to preview the Delete project control and confirmation used for local projects, including when Cloud asks you to sign in again.",
};
export const ExtensionSettings = { args: { extensionViews: true } };
export const NavigationLoading = { args: { navigationLoading: true } };
export const ContentLoading = { args: { contentLoading: true } };
export const NavigationAndContentLoading = { args: { navigationLoading: true, contentLoading: true } };
