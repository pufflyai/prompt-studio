import { Box, Button, Center, Dialog, HStack, IconButton, Portal, Stack, Text } from "@chakra-ui/react";
import type { ExtensionSettingValueRecord } from "@pstdio/sdk/api";
import { AlertMessage, ListRow } from "@pstdio/ui";
import { ChevronRight, Download, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { ExtensionIcon } from "@/modules/extensions/components/extension-icon";
import { ExtensionAuthorBadge, ExtensionScopeBadge } from "@/modules/extensions/components/extension-labels";
import { ExtensionSettingsForm } from "@/modules/extensions/components/extension-settings-form";
import { ExtensionToggle } from "@/modules/extensions/components/extension-toggle";
import {
  ExtensionsDetailLayout,
  ExtensionsDialogHeader,
} from "@/modules/extensions/components/extensions-dialog-header";
import { ContributionDirectory, ContributionFoldouts } from "./extension-contributions";
import { CopyValue, SourceDetails } from "./extension-source";
import { planner } from "./planner";
import { PreviewTabs } from "./preview-tabs";

interface DetailProps {
  layout: "foldouts" | "directory" | "preview";
  scenario: "installed" | "available" | "update" | "failed";
  narrow: boolean;
}

const initialSettings: ExtensionSettingValueRecord[] = [
  {
    key: "refinement.updateCanvasDesign",
    title: "Update canvas designs for UI changes",
    type: "boolean",
    default: true,
    value: true,
    extensionId: planner.extensionId,
    scope: "project",
    source: "default",
  },
  {
    key: "implementation.adversarialReview",
    title: "Run an independent review before finishing work",
    type: "boolean",
    default: true,
    value: true,
    extensionId: planner.extensionId,
    scope: "project",
    source: "default",
  },
];

const Settings = (props: {
  settings: ExtensionSettingValueRecord[];
  onChange: (key: string, value: unknown) => void;
}) => {
  return (
    <Dialog.Root placement="center" size="lg">
      <Dialog.Trigger asChild>
        <Button size="sm" variant="outline">
          <SlidersHorizontal />
          Configure
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Settings · Project Planner</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <ExtensionSettingsForm
                settings={props.settings}
                resolveString={(value) => (typeof value === "string" ? value : "")}
                executeOptionCommand={async () => []}
                onChangeSetting={props.onChange}
              />
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <Button size="sm">Done</Button>
              </Dialog.CloseTrigger>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};

const DetailFrame = (props: DetailProps) => {
  const { layout, scenario, narrow } = props;
  const [page, setPage] = useState<"closed" | "list" | "detail">("detail");
  const [state, setState] = useState(scenario);
  const [settings, setSettings] = useState(initialSettings);
  const [enabled, setEnabled] = useState(true);
  const available = state === "available";
  const failed = state === "failed";
  const extension = {
    ...planner,
    version: state === "update" || failed ? "0.51.0" : planner.version,
    canUpgrade: state === "update",
    enabled,
  };
  const install = () => {
    setEnabled(true);
    setState("installed");
  };
  const source = (
    <SourceDetails key={state} extension={extension} available={available} onRemove={() => setState("available")} />
  );

  const header = (
    <Stack gap="md" px={narrow ? "md" : "xl"} py="lg">
      <HStack gap="md" flexWrap="wrap">
        <Center boxSize="16" bg="bg.accent-primary.default" color="fg.button.primary.default" borderRadius="sm">
          <ExtensionIcon name={extension.icon} size="md" />
        </Center>
        <Stack gap="2xs" flex="1" minW="48">
          <HStack gap="sm" flexWrap="wrap">
            <Text as="h1" textStyle="heading/M">
              {extension.displayName}
            </Text>
            <Text textStyle="label/S/regular" color="fg.muted">
              v{extension.version}
            </Text>
          </HStack>
          <HStack gap="xs">
            <ExtensionAuthorBadge author={extension.author} />
            {!available && <ExtensionScopeBadge scope={extension.scope} />}
          </HStack>
        </Stack>
        {available ? (
          <Button size="sm" variant="primary" onClick={install}>
            <Download />
            Install
          </Button>
        ) : (
          <HStack gap="sm" flexWrap="wrap">
            {!failed && enabled && (
              <Settings
                settings={settings}
                onChange={(key, value) =>
                  setSettings(settings.map((row) => (row.key === key ? { ...row, value } : row)))
                }
              />
            )}
            {extension.canUpgrade && (
              <Button size="sm" variant="primary" onClick={() => setState("installed")}>
                Upgrade
              </Button>
            )}
            <HStack gap="xs">
              <Text textStyle="label/S/regular" color="fg.muted">
                {enabled ? "Enabled" : "Disabled"}
              </Text>
              <ExtensionToggle name={extension.displayName} enabled={enabled} onToggle={setEnabled} />
            </HStack>
          </HStack>
        )}
      </HStack>
      <Text textStyle="paragraph/M/regular" color="fg.muted">
        {extension.description}
      </Text>
      {failed && enabled && (
        <AlertMessage
          status="error"
          title="Project Planner couldn’t load"
          dismissible={false}
          endElement={<Button onClick={install}>Upgrade</Button>}
        >
          This version is incompatible with Prompt Studio. Upgrade to v{planner.version} to continue.
        </AlertMessage>
      )}
    </Stack>
  );

  if (page === "closed") return <Button onClick={() => setPage("detail")}>Open extension details</Button>;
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
            {layout === "foldouts" && <ContributionFoldouts source={source} narrow={narrow} />}
            {layout === "preview" && <PreviewTabs source={source} narrow={narrow} />}
            {layout === "directory" && <ContributionDirectory source={source} narrow={narrow} />}
          </Stack>
        </ExtensionsDetailLayout>
      )}
      <HStack position="absolute" top="0" right="sm" h="12" gap="xs">
        {page === "detail" && (
          <CopyValue label="Copy link" value="https://example.com/projects/example/extensions/pstdio.planner" />
        )}
        <IconButton aria-label="Close extensions" variant="ghost" size="xs" onClick={() => setPage("closed")}>
          <X />
        </IconButton>
      </HStack>
    </Box>
  );
};

export const ExtensionDetail = (props: DetailProps) => (
  <Center bg="bg.muted" p="lg" minW="0">
    <DetailFrame key={props.scenario} {...props} />
  </Center>
);
