import { Text } from "@chakra-ui/react";
import { Header, resolveFileIconElement, useFileIconThemePreference } from "@pstdio/ui";
import { createPortal } from "react-dom";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { useControlSlot } from "../../shell/header/control-slot";

export const FileRendererPathHeader = (props: {
  instanceId?: string;
  fileName: string;
  filePath: string;
  dirty?: boolean;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { fileName, filePath, dirty } = props;
  const { activeFileIconTheme } = useFileIconThemePreference();

  const slot = useControlSlot(`file-path:${props.instanceId}`);
  const path = (
    <>
      {resolveFileIconElement(fileName, { theme: activeFileIconTheme, size: 12 })}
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
    </>
  );
  return slot ? (
    createPortal(path, slot)
  ) : (
    <Header variant="narrow" flexShrink={0} gap="2xs" bg="bg" borderBottomWidth="1px" borderColor="border.subtle">
      {path}
    </Header>
  );
};
