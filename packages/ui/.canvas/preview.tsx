import { ChakraProvider } from "@chakra-ui/react";
import type { CanvasPreview } from "@pstdio/canvas";
import { psTheme } from "@/theme";

// Each frame applies its canvas theme through the shared `Gallery` frame in `examples/gallery`.
const preview: CanvasPreview = {
  decorators: [
    (Frame) => (
      <ChakraProvider value={psTheme}>
        <Frame />
      </ChakraProvider>
    ),
  ],
};
export default preview;
