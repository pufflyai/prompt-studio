import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { ExtensionIdentity } from "./extension-identity";

export const ExtensionPackMembers = ({ members }: { members?: readonly string[] }) => {
  const { t } = useTranslation("projects");
  if (!members?.length) return null;
  return (
    <Stack gap="xs" data-testid="extension-pack-members">
      <Text textStyle="label/M/medium">{t("projectSettings.extensionsPanel.title")}</Text>
      {members.map((id) => (
        <ExtensionIdentity key={id} value={id} />
      ))}
    </Stack>
  );
};
