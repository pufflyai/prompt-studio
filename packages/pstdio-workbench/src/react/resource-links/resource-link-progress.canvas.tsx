import { Button, HStack, Stack } from "@chakra-ui/react";
import { ListRow } from "@pstdio/ui";
import { ResourceLinkProgress } from "pstdio-dashboard/workbench-source/shell/resource-links/resource-link-progress.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { useState } from "react";

export default { title: "Product/Workbench/Resource links/Link changes" };

export const LinkChangeFeedback = () => {
  const [state, setState] = useState<"idle" | "pending" | "unconfirmed">("idle");
  return (
    <WorkbenchThemeProvider>
      <Stack gap="3" p="4" maxW="md">
        <ResourceLinkProgress pending={state === "pending"} unconfirmed={state === "unconfirmed"} />
        <ListRow label="Build notes" description="Outgoing · context" />
        {state === "idle" && <ListRow label="Implementation workspace" description="Outgoing · source" />}
        <HStack>
          <Button onClick={() => setState("pending")}>Remove link</Button>
          <Button onClick={() => setState("unconfirmed")}>Lose response</Button>
          <Button onClick={() => setState("idle")}>Reset</Button>
        </HStack>
      </Stack>
    </WorkbenchThemeProvider>
  );
};
