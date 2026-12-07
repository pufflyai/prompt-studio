import "@pstdio/ui/style.css";
import { ChakraProvider } from "@chakra-ui/react";
import type { CanvasPreview } from "@pstdio/canvas";
import { psTheme } from "@pstdio/legacy-ui/theme";
import { ThemePreferenceProvider } from "@pstdio/ui";

export default {
  decorators: [
    (Frame, { theme }) => (
      <ChakraProvider value={psTheme}>
        <ThemePreferenceProvider
          initialPreference={theme.id}
          themePreferences={[theme]}
          storage={{ getItem: () => null, setItem: () => {} }}
        >
          <Frame />
        </ThemePreferenceProvider>
      </ChakraProvider>
    ),
  ],
} satisfies CanvasPreview;
