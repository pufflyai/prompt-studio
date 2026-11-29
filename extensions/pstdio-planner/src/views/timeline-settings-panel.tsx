import { Button, Stack } from "@chakra-ui/react";
import { defineExtensionView, type GuestHost } from "@pstdio/sdk/extensions";
import { ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { type PlanCreation, PlanCreationDialog } from "../timeline/view/plan-creation-dialog";
import { createPlanClient } from "../timeline/view/use-plan";
import { renderTicketRoot } from "./view-root";

export function TimelineSettings({ host }: { host: GuestHost }) {
  const [client] = useState(() => createPlanClient(host));
  const [editor, setEditor] = useState<PlanCreation>();
  return (
    <ScrollArea h="full" minH="0">
      <Stack maxW="3xl" w="full" mx="auto" px="lg" pb="lg" gap="sm" align="start">
        <Button size="sm" variant="outline" onClick={() => setEditor({ kind: "track" })}>
          Add track
        </Button>
        <Button size="sm" variant="outline" onClick={() => setEditor({ kind: "deadline" })}>
          Add milestone
        </Button>
        {editor ? (
          <PlanCreationDialog
            editor={editor}
            client={client}
            onDone={() => setEditor((current) => (current === editor ? undefined : current))}
          />
        ) : null}
      </Stack>
    </ScrollArea>
  );
}

export default defineExtensionView({
  render({ mount, host }) {
    return renderTicketRoot(mount, <TimelineSettings host={host} />);
  },
});
