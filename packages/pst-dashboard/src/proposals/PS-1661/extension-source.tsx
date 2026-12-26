import { Button, Dialog, HStack, Icon, Input, Portal, Stack, Text } from "@chakra-ui/react";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { CopyButton, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Check, Database, Link2, Workflow } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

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

interface DetailRowProps {
  heading: string;
  narrow: boolean;
  children: ReactNode;
}

const DetailRow = ({ heading, narrow, children }: DetailRowProps) => (
  <Stack
    as="section"
    direction={narrow ? "column" : "row"}
    align={narrow ? "stretch" : "center"}
    gap={narrow ? "sm" : "md"}
  >
    <Text as="h2" textStyle="label/L/medium" minW="28" flexShrink="0">
      {heading}
    </Text>
    {children}
  </Stack>
);

const permissions = [
  { icon: Database, description: "Read and save tickets in this project." },
  { icon: Workflow, description: "Link workspaces and start agent sessions for tickets." },
];

export const ProjectAccess = ({ narrow }: { narrow: boolean }) => (
  <DetailRow heading="Project access" narrow={narrow}>
    <Stack as="ul" listStyleType="none" direction={narrow ? "column" : "row"} flex="1" gap="sm">
      {permissions.map(({ icon, description }) => (
        <SimpleCard as="li" key={description} flex="1">
          <SimpleCardBody px={narrow ? "xs" : "md"} py="sm">
            <HStack gap="xs">
              <Icon as={icon} boxSize="4" color="fg.muted" flexShrink="0" />
              <Text textStyle="label/S/regular">{description}</Text>
            </HStack>
          </SimpleCardBody>
        </SimpleCard>
      ))}
    </Stack>
  </DetailRow>
);

interface DetailValueProps {
  label: string;
  value: string;
  narrow: boolean;
  copyLabel?: string;
}

const DetailValue = ({ label, value, narrow, copyLabel }: DetailValueProps) => (
  <HStack gap={narrow ? "3xs" : "2xs"} minW="0">
    <Text
      textStyle={narrow ? "label/XS" : "label/S/regular"}
      minW={narrow ? "10" : undefined}
      color="fg.muted"
      flexShrink="0"
    >
      {label}
    </Text>
    <Text textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
      {value}
    </Text>
    <CopyValue label={copyLabel ?? `Copy ${label.toLowerCase()}`} value={value} />
  </HStack>
);

interface SourceProps {
  extension: ProjectExtensionInstance;
  available: boolean;
  narrow: boolean;
}

export const SourceDetails = ({ extension, available, narrow }: SourceProps) => (
  <DetailRow heading="Source" narrow={narrow}>
    <Stack direction={narrow ? "column" : "row"} gap={narrow ? "xs" : "md"} minW="0">
      <DetailValue narrow={narrow} label="ID" copyLabel="Copy extension ID" value={extension.extensionId} />
      <DetailValue narrow={narrow} label="Registry" value="https://base.prompt.studio/psx/pstdio.planner" />
      {!available && <DetailValue narrow={narrow} label="Folder" value={extension.sourcePath} />}
    </Stack>
  </DetailRow>
);
