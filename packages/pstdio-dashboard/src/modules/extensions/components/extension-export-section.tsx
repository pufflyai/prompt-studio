import { Button, HStack, Separator, Stack, Text } from "@chakra-ui/react";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";

interface ExtensionExportSectionProps {
  exporting?: boolean;
  disabled?: boolean;
  onExport: () => void;
}

export const ExtensionExportSection = ({ exporting, disabled, onExport }: ExtensionExportSectionProps) => {
  const { t } = useTranslation("projects");
  return (
    <Stack gap="lg">
      <Separator borderColor="border.subtle" />
      <Stack gap="2xs" paddingX="lg">
        <Text textStyle="label/XS/medium" color="fg.subtle" textTransform="uppercase" letterSpacing="0.06em">
          {t("projectSettings.extensionsPanel.detail.exportTitle", "Export")}
        </Text>
        <HStack justifyContent="space-between">
          <Text textStyle="label/XS" color="fg.muted">
            {t("projectSettings.extensionsPanel.detail.exportHint", "Download this extension as a ZIP file to share.")}
          </Text>
          <Button
            variant="outline"
            size="2xs"
            onClick={onExport}
            loading={exporting}
            disabled={disabled}
            data-testid="extension-export"
          >
            <Download size={12} />
            {t("projectSettings.extensionsPanel.detail.exportAction", "Export extension")}
          </Button>
        </HStack>
      </Stack>
    </Stack>
  );
};
