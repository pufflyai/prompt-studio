import { Badge, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import type { ExampleHost } from "../view-context";
import { BackToProject } from "./back-to-project";
import { pigeonFolderMessages, pigeonFolders } from "./pigeon-messages";
import { pigeonStore } from "./pigeon-state";
import { RowButton } from "./row-button";

export const Mailboxes = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(pigeonStore);
  return (
    <Stack h="full" gap="0" fontFamily="heading">
      <Stack gap="xs" px="sm" pt="xs" pb="lg">
        <HStack gap="xs" h="8">
          <BackToProject />
          <ExampleIcon name="Feather" size={14} />
          <Text fontSize="xs" fontWeight="bold">
            Pigeon
          </Text>
        </HStack>
        <Button variant="outline" size="sm" onClick={() => pigeonStore.setState({ composing: true })}>
          <ExampleIcon name="PenLine" /> Compose
        </Button>
      </Stack>
      <ScrollArea flex="1" minH="0">
        <Stack as="nav" aria-label="Mailboxes" gap="2xs" px="1">
          {pigeonFolders.map((folder) => {
            const selected = state.folder === folder.label;
            return (
              <RowButton
                key={folder.label}
                aria-current={selected ? "page" : undefined}
                gap="xs"
                h="8"
                px="2"
                borderRadius="xs"
                bg={selected ? "bg.active" : undefined}
                _hover={{ bg: selected ? "bg.active" : "bg.hover" }}
                onClick={async () => {
                  await pigeonStore.setState({ folder: folder.label, query: "" });
                  const first = pigeonFolderMessages(pigeonStore.getState())[0];
                  await host.page.updateParams({ selection: first?.id ?? null });
                }}
              >
                <ExampleIcon name={folder.icon} size={15} color={selected ? "fg" : "fg.muted"} />
                <Text
                  flex="1"
                  fontSize="sm"
                  color={selected ? "fg" : "fg.muted"}
                  fontWeight={selected ? "medium" : "normal"}
                >
                  {folder.label}
                </Text>
                <Badge variant="outline" size="sm" borderRadius="xs">
                  {pigeonFolderMessages(state, folder.label).length}
                </Badge>
              </RowButton>
            );
          })}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};

export const PigeonStatus = () => {
  const state = useExampleStore(pigeonStore);
  const unread = pigeonFolderMessages(state, "Inbox").filter((thread) => thread.unread).length;
  return (
    <HStack h="full" px="xs" fontFamily="heading">
      <Text role="status" fontSize="xs">
        {state.notice || `${unread} unread in Inbox`}
      </Text>
    </HStack>
  );
};
