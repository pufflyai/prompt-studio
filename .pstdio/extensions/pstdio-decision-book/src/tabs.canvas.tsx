import "@pstdio/ui/style.css";
import { Stack } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { TabPreview } from "./adaptive-tabs";
export default { title: "Extensions/Decision Book/Tab overflow" };
export function ResponsiveTabs() {
  return (
    <ChakraProvider value={psTheme}>
      <Stack p="sm" bg="bg" color="fg">
        <TabPreview />
      </Stack>
    </ChakraProvider>
  );
}
