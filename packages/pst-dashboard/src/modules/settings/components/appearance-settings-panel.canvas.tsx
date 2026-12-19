import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { defaultThemePreferences, ThemePreferenceProvider } from "@pstdio/ui";
import { useState } from "react";
import { createWorkbench } from "@/workbench/public/index";
import { AppearanceSettingsPanel } from "./appearance-settings-panel";

const themePreferences = [
  ...defaultThemePreferences,
  { id: "lab.paper", title: "Paper", mode: "light" as const },
  { id: "lab.ember", title: "Ember", mode: "dark" as const },
];
const AppearanceExample = () => {
  const [workbench] = useState(() => {
    const instance = createWorkbench();
    instance.layout.registerPanel({
      id: "appearance.inspector",
      title: "Inspector",
      region: "side",
      rendererId: "appearance.inspector",
      eligibleLocations: {},
    });
    return instance;
  });
  return <AppearanceSettingsPanel workbench={workbench} />;
};
const meta = {
  title: "Product/Settings/Appearance",
  component: AppearanceExample,
  decorators: [
    (Story) => (
      <ThemePreferenceProvider initialPreference="pstdio-dark" themePreferences={themePreferences}>
        <Story />
      </ThemePreferenceProvider>
    ),
  ],
} satisfies CanvasMeta<typeof AppearanceExample>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Default: Story = {
  id: "settings-appearance--default",
  description:
    "Choose the default Side Panel, show or hide its bubble, and choose Snap to alignment or Move freely for the floating panel alongside the theme preferences.",
};
