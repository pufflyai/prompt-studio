import "@pstdio/ui/style.css";
import { HStack, Text } from "@chakra-ui/react";
import { defineExtensionView } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Flag } from "lucide-react";
import { createRoot } from "react-dom/client";

export default defineExtensionView({
  render({ mount, t }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <HStack h="100dvh" w="max-content" gap="xs" color="fg">
          <Flag size="1em" />
          <Text textStyle="label/S/medium">{t("flags.indicator", "Flags")}</Text>
        </HStack>
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
