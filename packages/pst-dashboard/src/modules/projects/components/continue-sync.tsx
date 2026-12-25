import { Button, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useTranslation } from "react-i18next";

export const ContinueSync = ({
  name,
  working,
  failed,
  onContinue,
}: {
  name: string;
  working: boolean;
  failed: boolean;
  onContinue: () => void;
}) => {
  const { t } = useTranslation("projects");
  return (
    <Stack gap="xs" ps="lg">
      <Text textStyle="label/S/regular">
        {t("cloudStatus.waitingForChanges", {
          defaultValue: "Waiting for a device that has all of this project’s changes.",
        })}
      </Text>
      <Text textStyle="label/XS" color="fg.muted">
        {t("cloudStatus.continueExplanation", {
          defaultValue:
            "If you continue, other devices will start from this copy of {{name}}. They’ll send their remaining edits when they reconnect.",
          name,
        })}
      </Text>
      <Button size="xs" variant="outline" alignSelf="start" loading={working} onClick={onContinue}>
        {t("cloudStatus.continueHere", { defaultValue: "Continue from this device" })}
      </Button>
      {failed && (
        <AlertMessage
          compact
          status="error"
          title={t("cloudStatus.continueFailed", {
            defaultValue: "Couldn’t continue sync. Check your connection and try again.",
          })}
        />
      )}
    </Stack>
  );
};
