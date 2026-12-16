import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import {
  initialNotificationSettings,
  type NotificationAccess,
  type NotificationSettings,
} from "pstdio-api-contracts/desktop-notifications";
import { useTranslation } from "react-i18next";

interface Props extends NotificationAccess {
  sources: Map<string, string>;
  save: (next: NotificationSettings) => void;
  test: () => void;
}

export const DesktopNotificationSettings = (props: Props) => {
  const { settings, supported, blocked, sources, save, test } = props;
  const { t } = useTranslation("settings");
  if (!supported) return <Text textStyle="body/S">{t("desktopAlerts.unsupported")}</Text>;
  if (!settings)
    return (
      <Stack gap="md" align="start">
        <Text textStyle="body/S">{t("desktopAlerts.intro")}</Text>
        <Button size="sm" variant="primary" onClick={() => save(initialNotificationSettings())}>
          {t("desktopAlerts.enable")}
        </Button>
      </Stack>
    );
  const modes = (["away", "background", "always", "never"] as const).map((id) => ({
    id,
    name: t(`desktopAlerts.${id}`),
  }));
  const toggle = (id: "question" | "approval" | "success" | "failure" | "sound") => (
    <ParamEditorRow
      key={id}
      param={{ type: "boolean", id, name: t(`desktopAlerts.${id}`), defaultValue: settings[id] }}
      onChange={(_, value) => save({ ...settings, [id]: value === true })}
    />
  );
  return (
    <Stack gap="0">
      <ParamEditorRow
        param={{
          type: "selection",
          id: "mode",
          name: t("desktopAlerts.mode"),
          options: modes,
          defaultValue: settings.mode,
        }}
        onChange={(_, value) => {
          const mode = modes.find((m) => m.id === value);
          if (mode) save({ ...settings, mode: mode.id });
        }}
      />
      {settings.mode !== "never" && (
        <>
          {toggle("question")}
          {toggle("approval")}
          {toggle("success")}
          {toggle("failure")}
          {sources.size > 0 && (
            <>
              <Text mx="sm" mt="sm" textStyle="label/M/medium">
                {t("desktopAlerts.extensions")}
              </Text>
              <Text mx="sm" mb="xs" color="fg.muted" textStyle="body/S">
                {t("desktopAlerts.trust")}
              </Text>
              {Array.from(sources, ([id, name]) => (
                <ParamEditorRow
                  key={id}
                  param={{ type: "boolean", id, name, defaultValue: settings.extensions.includes(id) }}
                  onChange={(_, value) => {
                    const extensions = settings.extensions.filter((key) => key !== id);
                    if (value === true) extensions.push(id);
                    save({ ...settings, extensions });
                  }}
                />
              ))}
            </>
          )}
          <Box my="sm" borderTopWidth="1px" borderColor="border.subtle" />
          {toggle("sound")}
          {blocked && (
            <Text mx="sm" textStyle="body/S" role="alert">
              {t("desktopAlerts.blocked")}
            </Text>
          )}
          <Button alignSelf="start" mx="sm" mt="md" size="sm" variant="outline" onClick={test}>
            {t("desktopAlerts.test")}
          </Button>
        </>
      )}
    </Stack>
  );
};
