import { Button, Dialog, HStack, Icon, Input, Portal, Stack, Text } from "@chakra-ui/react";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { CopyButton, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Check, Database, Link2, Workflow } from "lucide-react";
import { useRef, useState } from "react";

// Canvas frames can run without clipboard permission. Keep the same value selectable in that case.
export const CopyValue = (props: { label: string; value: string; link?: boolean }) => {
  const { label, value, link } = props;
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      {link ? (
        <Button
          variant="ghost"
          size="xs"
          onBlur={() => setCopied(false)}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
            } catch {
              setManual(true);
            }
          }}
        >
          {copied ? <Check /> : <Link2 />}
          {copied ? "Copied" : label}
        </Button>
      ) : (
        <CopyButton size="xs" label={label} text={value} onCopyError={() => setManual(true)} />
      )}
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

const DetailValue = ({ label, value }: { label: string; value: string }) => (
  <Stack gap="0" minW="0">
    <Text textStyle="label/S/regular" color="fg.muted">
      {label}
    </Text>
    <HStack gap="xs">
      <Text textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
        {value}
      </Text>
      <CopyValue label={`Copy ${label.toLowerCase()}`} value={value} />
    </HStack>
  </Stack>
);

const permissions = [
  { title: "Tickets", icon: Database, description: "Read and save tickets in this project." },
  {
    title: "Workspaces and agents",
    icon: Workflow,
    description: "Link workspaces and start agent sessions for tickets.",
  },
];

export const ProjectAccess = ({ narrow }: { narrow: boolean }) => (
  <Stack as="section" gap="sm">
    <Text as="h2" textStyle="label/L/medium">
      Project access
    </Text>
    <Stack as="ul" listStyleType="none" direction={narrow ? "column" : "row"} gap="sm">
      {permissions.map(({ title, icon, description }) => (
        <SimpleCard as="li" key={title} flex="1" minW="0">
          <SimpleCardBody>
            <HStack gap="sm" align="start">
              <Icon as={icon} boxSize="5" color="fg.muted" flexShrink="0" />
              <Stack gap="2xs">
                <Text as="h3" textStyle="label/M/medium">
                  {title}
                </Text>
                <Text textStyle="label/S/regular" color="fg.muted">
                  {description}
                </Text>
              </Stack>
            </HStack>
          </SimpleCardBody>
        </SimpleCard>
      ))}
    </Stack>
  </Stack>
);

interface SourceProps {
  extension: ProjectExtensionInstance;
  available: boolean;
}

export const SourceDetails = (props: SourceProps) => {
  const { extension, available } = props;
  return (
    <Stack as="section" gap="xs">
      <Text as="h2" textStyle="label/L/medium">
        Source
      </Text>
      <Text textStyle="label/S/regular" color="fg.muted">
        {available
          ? "Installing makes Project Planner available to all projects on this device."
          : "All projects on this device share this installation. Each project can turn it on or off separately."}
      </Text>
      <HStack flexWrap="wrap" align="start" columnGap="2xl" rowGap="sm">
        <DetailValue label="Extension ID" value={extension.extensionId} />
        <DetailValue label="Registry" value="https://base.prompt.studio/psx/pstdio.planner" />
        {!available && <DetailValue label="Folder" value={extension.sourcePath} />}
      </HStack>
    </Stack>
  );
};
