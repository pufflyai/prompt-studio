import { Stack, Text } from "@chakra-ui/react";
import { type CanvasDecorator, CanvasThemeContext } from "@pstdio/canvas";
import { type ComponentType, type ReactNode, useContext } from "react";
import { ThemePreferenceProvider } from "@/utils/theme-preference";
import { ComponentGallery } from "./gallery/foundations/component-gallery";
import { resolveGalleryTheme } from "./gallery-theme";

// The host picks each frame's theme, so frames never store a theme choice.
const storage = { getItem: () => null, setItem: () => {} };

/** Applies the frame's canvas theme to the page with the regular theme preference provider. */
export const GalleryTheme = (props: { children: ReactNode }) => {
  const theme = resolveGalleryTheme(useContext(CanvasThemeContext));
  return (
    <ThemePreferenceProvider initialPreference={theme.id} themePreferences={[theme]} storage={storage}>
      {props.children}
    </ThemePreferenceProvider>
  );
};

/** A canvas decorator that applies the frame's theme, for canvases that lay out their own frames. */
export const withGalleryTheme: CanvasDecorator = (Frame) => (
  <GalleryTheme>
    <Frame />
  </GalleryTheme>
);

interface GalleryProps {
  /** Shown above the example. Full-screen frames have no title. */
  title?: string;
  /** Render the example as a page that owns the whole frame, for frames declared `fullscreen`. */
  fullscreen?: boolean;
  /** The example to show, usually a `createExamples` component. */
  example?: ComponentType;
  children?: ReactNode;
}

/** The shared frame for every `@pstdio/ui` example: it applies the canvas theme and lays out one example. */
export const Gallery = (props: GalleryProps) => {
  const { title, fullscreen, example: Example, children } = props;
  const content = Example ? <Example /> : children;
  // Full-screen examples often size themselves to the viewport, so any chrome around them would
  // grow the frame on every measurement.
  if (fullscreen) return <GalleryTheme>{content}</GalleryTheme>;
  return (
    <GalleryTheme>
      <Stack as="main" gap="md" p="lg" bg="bg" color="fg">
        {title && (
          <Text as="h1" textStyle="heading/S/medium">
            {title}
          </Text>
        )}
        {content}
      </Stack>
    </GalleryTheme>
  );
};

/** Every foundation control on one page, in the frame's theme. */
export const ControlsGallery = () => (
  <Gallery fullscreen>
    <ComponentGallery />
  </Gallery>
);
