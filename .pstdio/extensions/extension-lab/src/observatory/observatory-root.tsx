import "@pstdio/ui/style.css";
import { Box, Text } from "@chakra-ui/react";
import { createWebviewClient, type GuestHost, type ResourceRef } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { examplesChanged } from "../state-events";
import type { observatoryCommands } from "./commands";
import type { PlannedTarget } from "./data";

export interface ObservatoryProps {
  projectId?: string;
  resource?: ResourceRef;
}
interface Props {
  host: GuestHost;
  children(targets: PlannedTarget[]): ReactNode;
}
const Targets = ({ host, children }: Props) => {
  const [client] = useState(() => createWebviewClient<typeof observatoryCommands>(host));
  const { data, error } = useWebviewCommandQuery(
    client.commands["observatory.targets"].query(undefined, { events: [examplesChanged] }),
  );
  if (data) return children(data);
  return (
    <Text role={error ? "alert" : "status"} p="md" color="fg.muted">
      {error ? String(error) : "Reading the sky…"}
    </Text>
  );
};
export const ObservatoryRoot = (props: Props) => (
  <ChakraProvider value={psTheme}>
    <Box h="100dvh" bg="bg" color="fg" overflow="hidden">
      <Targets {...props} />
    </Box>
  </ChakraProvider>
);
