import { Box, Button, Dialog, HStack, Icon, Input, Portal, Stack, Text } from "@chakra-ui/react";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { CopyButton } from "@pstdio/ui";
import { Database, Workflow } from "lucide-react";
import { useRef, useState } from "react";
import { ExtensionDeleteSection } from "@/modules/extensions/components/extension-delete-section";
import { ExtensionExportSection } from "@/modules/extensions/components/extension-export-section";

// Canvas frames can run without clipboard permission. Keep the same value selectable in that case.
export const CopyValue = (props: { label: string; value: string }) => {
  const { label, value } = props;
  const [manual, setManual] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <CopyButton size="xs" label={label} text={value} onCopyError={() => setManual(true)} />
      <Dialog.Root
        placement="center"
        open={manual}
        onOpenChange={(e) => setManual(e.open)}
        initialFocusEl={() => input.current}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>{label}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Input
                  ref={input}
                  aria-label={label}
                  readOnly
                  value={value}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" onClick={() => setManual(false)}>
                  Done
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
};

export const DetailValue = (props: { label: string; value: string }) => (
  <HStack gap="xs" flexWrap="wrap">
    <Text textStyle="label/S/regular" w="28" color="fg.muted">
      {props.label}
    </Text>
    <HStack gap="xs" flex="1" minW="40">
      <Text textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
        {props.value}
      </Text>
      <CopyValue label={`Copy ${props.label.toLowerCase()}`} value={props.value} />
    </HStack>
  </HStack>
);

interface SourceProps {
  extension: ProjectExtensionInstance;
  available: boolean;
  onRemove: () => void;
}

export const SourceDetails = (props: SourceProps) => {
  const { extension, available, onRemove } = props;
  const [confirm, setConfirm] = useState(false);
  const [exported, setExported] = useState(false);
  return (
    <Stack gap="lg" py="md">
      <Stack gap="sm" px="lg">
        <Text textStyle="label/M/medium">Project access</Text>
        <HStack gap="sm">
          <Icon as={Database} boxSize="4" color="fg.muted" />
          <Text textStyle="label/S/regular">Read and save tickets in this project.</Text>
        </HStack>
        <HStack gap="sm">
          <Icon as={Workflow} boxSize="4" color="fg.muted" />
          <Text textStyle="label/S/regular">Link workspaces and start agent sessions for tickets.</Text>
        </HStack>
      </Stack>
      <Stack gap="xs" px="lg">
        <Text textStyle="label/M/medium">Source</Text>
        <DetailValue label="Extension ID" value={extension.extensionId} />
        <DetailValue label="Registry" value="https://base.prompt.studio/psx/pstdio.planner" />
        {!available && <DetailValue label="Folder" value={extension.sourcePath} />}
      </Stack>
      {!available && (
        <>
          <Box>
            <ExtensionExportSection onExport={() => setExported(true)} />
            {exported && (
              <Text role="status" textStyle="label/XS" px="lg" color="fg.muted">
                Export simulated. No file was downloaded.
              </Text>
            )}
          </Box>
          <ExtensionDeleteSection scope={extension.scope} onUninstall={() => setConfirm(true)} />
          <Dialog.Root placement="center" open={confirm} onOpenChange={(e) => setConfirm(e.open)}>
            <Portal>
              <Dialog.Backdrop />
              <Dialog.Positioner>
                <Dialog.Content>
                  <Dialog.Header>
                    <Dialog.Title>Delete Project Planner?</Dialog.Title>
                  </Dialog.Header>
                  <Dialog.Body>This removes the sample extension from this preview.</Dialog.Body>
                  <Dialog.Footer>
                    <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                      Cancel
                    </Button>
                    <Button size="sm" variant="destructive" onClick={onRemove}>
                      Delete extension
                    </Button>
                  </Dialog.Footer>
                </Dialog.Content>
              </Dialog.Positioner>
            </Portal>
          </Dialog.Root>
        </>
      )}
    </Stack>
  );
};
