import { HStack, Stack, Text } from "@chakra-ui/react";
import type { ExtensionAuthor } from "@pstdio/sdk/api";
import { useTranslation } from "react-i18next";
import { ExtensionAuthorBadge, ExtensionLinkedFolderBadge, ExtensionScopeBadge } from "./extension-labels";

interface ExtensionInfoProps {
  author?: ExtensionAuthor;
  linkedFolder?: string;
  scope?: "repo" | "global";
  enabled?: boolean;
  releasedAt?: string | null;
}

export const ExtensionInfo = (props: ExtensionInfoProps) => {
  const { author, linkedFolder, scope, enabled, releasedAt } = props;
  const { t, i18n } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel" });
  const rows = [
    {
      label: t("detail.author"),
      value: linkedFolder ? (
        <ExtensionLinkedFolderBadge path={linkedFolder} />
      ) : (
        author && <ExtensionAuthorBadge author={author} />
      ),
    },
    {
      label: t("scope.label"),
      value: scope && (!enabled || scope === "global") && <ExtensionScopeBadge scope={scope} />,
    },
    {
      // Enablement is a project choice even when the source is installed globally.
      label: t("detail.enabledFor"),
      value: enabled && <ExtensionScopeBadge scope="repo" />,
    },
    {
      label: t("detail.released"),
      value: releasedAt && (
        <time dateTime={releasedAt} data-testid="extension-released">
          {new Date(releasedAt).toLocaleDateString(i18n.resolvedLanguage, { dateStyle: "medium" })}
        </time>
      ),
    },
  ];
  if (!rows.some((row) => row.value)) return null;
  return (
    <Stack as="dl" gap="xs" textStyle="label/S/regular">
      {rows.map(
        ({ label, value }) =>
          value && (
            <HStack key={label} gap="xs">
              <Text as="dt" color="fg.muted" minW="28">
                {label}
              </Text>
              <HStack as="dd" minW="0">
                {value}
              </HStack>
            </HStack>
          ),
      )}
    </Stack>
  );
};
