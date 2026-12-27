import { Badge, Center, HStack, Stack, Text } from "@chakra-ui/react";
import type { ExtensionAuthor } from "@pstdio/sdk/api";
import { type ReactNode, useContext } from "react";
import { useTranslation } from "react-i18next";
import { workbenchText } from "@/i18n/workbench-text";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionAuthorBadge, ExtensionLinkedFolderBadge } from "./extension-labels";
import { CopyValue } from "./extension-source";
import { DetailContext } from "./extensions-dialog-header";

interface HeaderProps {
  extension: {
    displayName: string;
    icon?: string;
    author?: ExtensionAuthor;
    publisher?: string;
    linkedFolder?: string;
  };
  version?: string | null;
  /** Publication time of the shown version. Folder, Git and offline sources have none. */
  releasedAt?: string | null;
  children: ReactNode;
}
export const ExtensionDetailHeader = ({ extension, version, releasedAt, children }: HeaderProps) => {
  const { t, i18n } = useTranslation("projects");
  const name = extension.displayName;
  const split = Math.max(0, name.length - 12);
  const { link } = useContext(DetailContext);
  return (
    <HStack px={{ base: "md", md: "xl" }} py="md" gap="md" flexWrap="wrap">
      <HStack gap="md" flex="1" flexBasis="64" minW="0">
        <Center
          boxSize={{ base: "12", md: "16" }}
          flexShrink="0"
          bg="bg.accent-primary.default"
          color="fg.button.primary.default"
          borderRadius="sm"
        >
          <ExtensionIcon name={extension.icon} size="md" />
        </Center>
        <Stack gap="2xs" minW="0">
          <HStack gap="sm" flexWrap="wrap">
            <Text as="h1" textStyle="heading/M" display="flex" minW="0" maxW="full" title={name} aria-label={name}>
              <Text as="span" minW="0" whiteSpace="pre" overflow="hidden" textOverflow="ellipsis">
                {name.slice(0, split)}
              </Text>
              <Text as="span" flexShrink="0" whiteSpace="pre-wrap" overflowWrap="anywhere" maxW="full">
                {name.slice(split)}
              </Text>
            </Text>
            {version && (
              <Badge size="sm" variant="chip" maxW="full">
                <Text as="span" truncate title={version}>
                  v{version}
                </Text>
              </Badge>
            )}
            {version && releasedAt && (
              <Text as="span" textStyle="label/XS" color="fg.muted" whiteSpace="nowrap">
                <time dateTime={releasedAt} data-testid="extension-released">
                  {t("projectSettings.extensionsPanel.detail.released", {
                    date: new Date(releasedAt).toLocaleDateString(i18n.resolvedLanguage, { dateStyle: "medium" }),
                  })}
                </time>
              </Text>
            )}
          </HStack>
          <HStack gap="sm" flexWrap="wrap">
            {extension.linkedFolder ? (
              <ExtensionLinkedFolderBadge path={extension.linkedFolder} />
            ) : (
              <ExtensionAuthorBadge
                author={
                  extension.author ??
                  (extension.publisher ? { kind: "publisher", publisher: extension.publisher } : undefined)
                }
              />
            )}
            {link && <CopyValue link label={workbenchText("copyLink")} value={link} />}
          </HStack>
        </Stack>
      </HStack>
      <HStack gap="md" justify="end" flexWrap="wrap" ms="auto" maxW="full">
        {children}
      </HStack>
    </HStack>
  );
};
