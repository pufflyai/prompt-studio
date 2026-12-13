import { Box, Button, Checkbox, Stack, Text } from "@chakra-ui/react";
import { ActionErrorSlot } from "@pstdio/ui";
import { useState } from "react";
import { ExtensionReloadBanner } from "./extension-reload-banner";

export default { title: "Product/Workbench/Feedback/Extension reload" };

export const ReloadExtension = () => {
  const [state, setState] = useState<"required" | "pending" | "failed" | "reloaded" | "dismissed">("required");
  const [fail, setFail] = useState(false);
  let title = "Kito Dev needs to be reloaded";
  let detail: string | undefined;
  if (state === "reloaded") {
    title = "Kito Dev reloaded";
    detail = "Try the action again.";
  } else if (state === "failed") {
    title = "Could not reload Kito Dev";
    detail = "The extension could not be loaded.";
  }
  return (
    <Box position="relative" h="280px" borderWidth="1px">
      <Stack position="absolute" top="md" insetInline="md" align="start">
        <Text>Writers’ Room</Text>
        <Checkbox.Root checked={fail} onCheckedChange={({ checked }) => setFail(checked === true)}>
          <Checkbox.HiddenInput />
          <Checkbox.Control />
          <Checkbox.Label>Simulate reload failure</Checkbox.Label>
        </Checkbox.Root>
        <Button onClick={() => setState("required")}>Show error</Button>
      </Stack>
      {state !== "dismissed" && (
        <ActionErrorSlot>
          <ExtensionReloadBanner
            title={title}
            detail={detail}
            reloadLabel="Reload extension"
            pending={state === "pending"}
            reloaded={state === "reloaded"}
            onDismiss={() => setState("dismissed")}
            onReload={
              state === "reloaded"
                ? undefined
                : () => {
                    setState("pending");
                    setTimeout(() => setState(fail ? "failed" : "reloaded"), 600);
                  }
            }
          />
        </ActionErrorSlot>
      )}
    </Box>
  );
};
