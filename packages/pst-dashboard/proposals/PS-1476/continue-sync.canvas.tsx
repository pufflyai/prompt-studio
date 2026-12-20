import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ItemSection } from "@pstdio/ui";
import { useState } from "react";
import { ContinueSync } from "./continue-sync";

export default { title: "Proposals/PS-1476 Continue project sync" };
export const WaitingForDevice = () => {
  const [state, setState] = useState<"waiting" | "working" | "failed" | "ready">("waiting");
  const [fail, setFail] = useState(false);
  return (
    <Stack gap="md" p="md" width="md">
      <Box>
        <ItemSection title="Sync activity" defaultOpen>
          <HStack mb="xs" textStyle="label/S/regular">
            <Text flex="1">Project Records</Text>
            <Text color="fg.muted">{state === "ready" ? "Synced" : "Waiting"}</Text>
          </HStack>
          {state !== "ready" && (
            <ContinueSync
              name="Project Records"
              working={state === "working"}
              failed={state === "failed"}
              onContinue={() => {
                setState("working");
                setTimeout(() => setState(fail ? "failed" : "ready"), 600);
              }}
            />
          )}
        </ItemSection>
      </Box>
      <HStack>
        <Button size="xs" variant="ghost" onClick={() => setFail(!fail)}>
          Simulate failure {fail ? "on" : "off"}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setState("waiting")}>
          Reset
        </Button>
      </HStack>
    </Stack>
  );
};
