import "@pstdio/ui/style.css";
import { Box, Text } from "@chakra-ui/react";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { type ReactViewProps, useWebviewCommandQuery } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState, useSyncExternalStore } from "react";
import { examplesChanged } from "../state-events";
import type { ExampleProps } from "../view-context";
import type { observatoryCommands } from "./commands";
import { Planetarium } from "./planetarium";

type Props = ReactViewProps<ExampleProps>;

const Connected = ({ host, page }: Props) => {
  const [client] = useState(() => createWebviewClient<typeof observatoryCommands>(host));
  const [failure, setFailure] = useState("");
  const selection = useSyncExternalStore(page.subscribe, () => page.params().selection);
  const { data, error } = useWebviewCommandQuery(
    client.commands["observatory.targets"].query(undefined, { events: [examplesChanged] }),
  );
  const run = async (command: "observatory.target.capture" | "observatory.target.start", id: string) => {
    try {
      setFailure("");
      await client.commands[command]({ observatoryTargetId: id });
    } catch (reason) {
      setFailure(String(reason));
    }
  };
  const problem = failure || (error ? String(error) : "");
  return (
    <>
      {problem ? (
        <Text role="alert" p="md" color="fg.error">
          {problem}
        </Text>
      ) : null}
      <Box flex="1" minH="0">
        {data ? (
          <Planetarium
            targets={data}
            selectedId={typeof selection === "string" ? selection : undefined}
            onSelect={({ id }) => void page.updateParams({ selection: id })}
            onCapture={({ id }) => run("observatory.target.capture", id)}
            onStart={({ id }) => run("observatory.target.start", id)}
          />
        ) : (
          <Text role="status" p="md" color="fg.muted">
            Opening the dome…
          </Text>
        )}
      </Box>
    </>
  );
};

export const ObservatoryRoot = (props: Props) => (
  <ChakraProvider value={psTheme}>
    <Box display="flex" flexDirection="column" h="100dvh" bg="bg" color="fg" overflow="hidden">
      <Connected {...props} />
    </Box>
  </ChakraProvider>
);
