import { Badge, Box, Button, Center, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ListRow, ScrollArea } from "@pstdio/ui";
import { ChevronRight, Download, X } from "lucide-react";
import { useState } from "react";
import { ExtensionIcon } from "@/modules/extensions/components/extension-icon";
import { ExtensionToggle } from "@/modules/extensions/components/extension-toggle";
import {
  ExtensionsDetailLayout,
  ExtensionsDialogHeader,
} from "@/modules/extensions/components/extensions-dialog-header";
import { ContributionFoldouts } from "./extension-contributions";
import { CopyValue, ProjectAccess, SourceDetails } from "./extension-source";
import { InstallationMenu } from "./installation-menu";
import { planner } from "./planner";

interface DetailProps {
  scenario: "installed" | "available" | "update" | "failed";
  narrow: boolean;
}

const focusOnMount = (element: HTMLElement | null) => element?.focus();

const DetailFrame = (props: DetailProps) => {
  const { scenario, narrow } = props;
  const [page, setPage] = useState<"closed" | "list" | "detail">("detail");
  const [state, setState] = useState(scenario);
  const [enabled, setEnabled] = useState(true);
  const available = state === "available";
  const failed = state === "failed";
  const extension = {
    ...planner,
    version: state === "update" || failed ? "0.51.0" : planner.version,
    canUpgrade: state === "update",
    enabled,
  };
  const upgrade = () => setState("installed");
  const install = () => {
    setEnabled(true);
    setState("installed");
  };

  const copyLink = (
    <CopyValue link label="Copy link" value="https://example.com/projects/example/extensions/pstdio.planner" />
  );
  const header = (
    <Stack gap="md" px={narrow ? "md" : "xl"} pt="lg" pb="md">
      <Stack direction={narrow ? "column" : "row"} gap="md" align={narrow ? "stretch" : "center"}>
        <HStack gap="md" flex="1" minW="0">
          <Center
            boxSize={narrow ? "12" : "16"}
            flexShrink="0"
            bg="bg.accent-primary.default"
            color="fg.button.primary.default"
            borderRadius="sm"
          >
            <ExtensionIcon name={extension.icon} size="md" />
          </Center>
          <Stack gap="2xs" minW="0">
            <HStack gap="sm" flexWrap="wrap">
              <Text as="h1" textStyle="heading/M">
                {extension.displayName}
              </Text>
              <Badge size="sm" variant="chip">
                v{extension.version}
              </Badge>
            </HStack>
            <HStack gap="sm" textStyle="label/S/regular" color="fg.muted">
              <Text>By Prompt Studio</Text>
              {(!narrow || available) && copyLink}
            </HStack>
          </Stack>
        </HStack>
        {available ? (
          <Button ref={focusOnMount} size="sm" variant="primary" onClick={install}>
            <Download />
            Install for all projects
          </Button>
        ) : (
          <HStack gap="md" justify="end" flexWrap="wrap">
            {extension.canUpgrade && (
              <Button size="sm" variant="primary" w={narrow ? "full" : undefined} onClick={upgrade}>
                Upgrade for all projects
              </Button>
            )}
            {narrow && <Box me="auto">{copyLink}</Box>}
            <ExtensionToggle
              name={`${extension.displayName} in this project`}
              enabled={enabled}
              onToggle={setEnabled}
            />
            <InstallationMenu enabled={enabled} onRemove={() => setState("available")} />
          </HStack>
        )}
      </Stack>
      <Text textStyle="paragraph/M/regular" color="fg.muted">
        {extension.description}
      </Text>
      {failed && (
        <AlertMessage
          status="error"
          title="Project Planner couldn’t load"
          dismissible={false}
          endElement={<Button onClick={upgrade}>Upgrade</Button>}
        >
          This version is incompatible with Prompt Studio. Upgrade to v{planner.version} for all projects on this
          device.
        </AlertMessage>
      )}
    </Stack>
  );

  if (page === "closed")
    return (
      <Button ref={focusOnMount} onClick={() => setPage("detail")}>
        Open extension details
      </Button>
    );
  return (
    <Box
      w="full"
      maxW={narrow ? "sm" : "5xl"}
      h="chat-content"
      bg="bg"
      borderRadius="sm"
      shadow="lg"
      borderWidth="1px"
      borderColor="border.subtle"
      position="relative"
      overflow="hidden"
    >
      {page === "list" ? (
        <Stack gap="md">
          <ExtensionsDialogHeader>{null}</ExtensionsDialogHeader>
          <Box px="md">
            <ListRow
              ref={focusOnMount}
              role="button"
              variant="full-width"
              label={planner.displayName}
              icon={<ExtensionIcon name={planner.icon} />}
              description={planner.description}
              endContent={<ChevronRight />}
              onActivate={() => setPage("detail")}
            />
          </Box>
        </Stack>
      ) : (
        <ExtensionsDetailLayout onBack={() => setPage("list")}>
          <Stack gap="0" h="full" minH="0">
            {header}
            <ScrollArea flex="1" minH="0">
              <Stack px={narrow ? "md" : "xl"} pb="lg" gap="lg">
                <ProjectAccess narrow={narrow} />
                <ContributionFoldouts narrow={narrow} />
                <SourceDetails extension={extension} available={available} narrow={narrow} />
              </Stack>
            </ScrollArea>
          </Stack>
        </ExtensionsDetailLayout>
      )}
      <Center position="absolute" top="0" right="sm" h="12">
        <IconButton aria-label="Close extensions" variant="ghost" size="xs" onClick={() => setPage("closed")}>
          <X />
        </IconButton>
      </Center>
    </Box>
  );
};

export const ExtensionDetail = ({ scenario, ...props }: DetailProps) => (
  <Center bg="bg.muted" p="lg" minW="0">
    <DetailFrame key={scenario} scenario={scenario} {...props} />
  </Center>
);
