import { Button, HStack, Icon, Input, Stack, Text } from "@chakra-ui/react";
import { CopyButton, ScopedDialog as Dialog, Portal, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Check, KeyRound, Link2, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import { ExtensionScopeBadge } from "./extension-labels";

export const CopyValue = (props: { label: string; value: string; link?: boolean }) => {
  const { label, value, link } = props;
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.detail" });
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const copyLink = async () => {
    const url = new URL(value, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManual(url);
    }
  };
  return (
    <>
      {link ? (
        <Button variant="ghost" size="xs" onBlur={() => setCopied(false)} onClick={copyLink}>
          {copied ? <Check /> : <Link2 />}
          {copied ? t("copied") : label}
        </Button>
      ) : (
        <CopyButton size="xs" label={label} text={value} onCopyError={() => setManual(value)} />
      )}
      {manual && (
        <Dialog.Root
          placement="center"
          open
          onOpenChange={(e) => {
            if (!e.open) setManual(undefined);
          }}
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
                    value={manual}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </Dialog.Body>
                <Dialog.Footer>
                  <Button size="sm" onClick={() => setManual(undefined)}>
                    {t("done")}
                  </Button>
                </Dialog.Footer>
              </Dialog.Content>
            </Dialog.Positioner>
          </Portal>
        </Dialog.Root>
      )}
    </>
  );
};

interface AccessProps {
  metadata?: DashboardExtensionMetadata;
  extensionId: string;
  environment?: string[];
}

export const ProjectAccess = ({ metadata, extensionId, environment = [] }: AccessProps) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.detail" });
  const capabilities = new Set(
    metadata?.views.flatMap((view) =>
      view.extensionId === extensionId && view.body.kind === "webview" ? (view.body.webview.capabilities ?? []) : [],
    ),
  );
  const groups = [
    { label: t("capabilities"), icon: ShieldCheck, items: [...capabilities] },
    { label: t("environment"), icon: KeyRound, items: environment },
  ].filter((group) => group.items.length);
  if (!groups.length) return null;
  return (
    <Stack as="section" gap="xs">
      <Text as="h2" textStyle="label/L/medium">
        {t("projectAccess")}
      </Text>
      <Stack as="ul" listStyleType="none" gap="xs">
        {groups.map(({ label, icon, items }) => (
          <SimpleCard as="li" key={label}>
            <SimpleCardBody px="xs" py="compact">
              <HStack gap="md" align="start">
                <Icon as={icon} boxSize="5" color="fg.muted" flexShrink="0" />
                <Stack direction={{ base: "column", md: "row" }} gap={{ base: "2xs", md: "md" }} minW="0">
                  <Text as="h3" textStyle="label/M/medium" minW={{ md: "56" }}>
                    {label}
                  </Text>
                  <Text textStyle="label/S/regular" color="fg.muted" overflowWrap="anywhere">
                    {items.join(", ")}
                  </Text>
                </Stack>
              </HStack>
            </SimpleCardBody>
          </SimpleCard>
        ))}
      </Stack>
    </Stack>
  );
};

interface SourceProps {
  extensionId: string;
  scope?: "global" | "repo";
  registry?: { url: string; extensionId: string };
  folder?: string;
  git?: string;
  linkedFolder?: string;
}

export const SourceDetails = ({ extensionId, scope, registry, folder, git, linkedFolder }: SourceProps) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.detail" });
  const fields = [
    { label: t("extensionId"), value: extensionId },
    { label: t("registry"), value: registry && `${registry.url.replace(/\/$/, "")}/${registry.extensionId}` },
    { label: "Git", value: git },
    { label: t("sourcePath"), value: folder },
    { label: t("linkedFolder"), value: linkedFolder },
  ];
  return (
    <Stack as="section" gap="xs">
      <HStack>
        <Text as="h2" textStyle="label/L/medium">
          {t("source")}
        </Text>
        {scope && <ExtensionScopeBadge scope={scope} />}
      </HStack>
      <Stack as="dl" gap={{ base: "xs", md: "0" }}>
        {fields.map(
          ({ label, value }) =>
            value && (
              <Stack
                key={label}
                direction={{ base: "column", md: "row" }}
                align={{ base: "start", md: "center" }}
                gap={{ base: "0", md: "xs" }}
              >
                <Text as="dt" textStyle="label/S/regular" color="fg.muted" minW="28">
                  {label}
                </Text>
                <HStack as="dd" gap="xs" minW="0" maxW="full">
                  <Text textStyle="label/S/regular" fontFamily="mono" overflowWrap="anywhere">
                    {value}
                  </Text>
                  <CopyValue label={t("copyField", { field: label })} value={value} />
                </HStack>
              </Stack>
            ),
        )}
      </Stack>
    </Stack>
  );
};
