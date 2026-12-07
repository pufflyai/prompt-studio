import "@pstdio/ui/style.css";
import type { CanvasPreview } from "@pstdio/canvas";
import { ThemePreferenceProvider } from "@pstdio/ui";

// The host picks each frame's theme, so frames never store a theme choice.
const storage = { getItem: () => null, setItem: () => {} };

const preview: CanvasPreview = {
  decorators: [
    (Frame, { theme }) => (
      <ThemePreferenceProvider initialPreference={theme.id} themePreferences={[theme]} storage={storage}>
        <Frame />
      </ThemePreferenceProvider>
    ),
  ],
};
export default preview;
