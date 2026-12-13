import { Text } from "@chakra-ui/react";
import { Header, resolveFileIconElement, useFileIconThemePreference } from "@pstdio/ui";
import { useTranslation } from "react-i18next";

export const FileRendererPathHeader = (props: { fileName: string; filePath: string; dirty?: boolean }) => {
  const { t: translate } = useTranslation("workbench");
  const { fileName, filePath, dirty } = props;
  const { activeFileIconTheme } = useFileIconThemePreference();

  return (
    <Header variant="narrow" flexShrink={0} gap="2xs" bg="bg" borderBottomWidth="1px" borderColor="border.subtle">
      {resolveFileIconElement(fileName, { theme: activeFileIconTheme })}
      <Text aria-label={`File path ${filePath}`} textStyle="label/S/regular" color="fg.muted" truncate>
        {filePath}
      </Text>
      {dirty && (
        <Text
          role="status"
          aria-label={translate("unsavedChanges")}
          title={translate("unsavedFile")}
          textStyle="label/S/regular"
          color="fg.muted"
        >
          ●
        </Text>
      )}
    </Header>
  );
};
