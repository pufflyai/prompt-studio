import { HStack, Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { Laptop, Monitor } from "lucide-react";
import type { ProjectSyncState } from "pstdio-api-contracts";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { useAccountDevices } from "@/shared/extensions/account-queries";

const OnlineDevices = ({ login }: { login: DeviceLogin }) => {
  const { t } = useTranslation("projects");
  const { data } = useAccountDevices(login);
  const online = data?.filter((device) => device.online);
  if (!online?.length) return null;
  return (
    <Stack gap="xs" w="full">
      <Text textStyle="label/S/medium" color="fg.muted">
        {t("cloudStatus.onlineDevices", { defaultValue: "Online devices" })}
      </Text>
      {online.map((device) => {
        const Icon = device.current ? Laptop : Monitor;
        return (
          <HStack key={device.id} gap="xs">
            <Icon size={14} aria-hidden />
            <Text textStyle="label/S/regular" flex="1" minW="0" overflowWrap="anywhere">
              {device.name}
            </Text>
            {device.current && (
              <Text textStyle="label/S/regular" color="fg.muted">
                {t("cloudStatus.currentDevice", { defaultValue: "This device" })}
              </Text>
            )}
          </HStack>
        );
      })}
    </Stack>
  );
};

export const CloudOnlineDevices = ({ state }: { state?: ProjectSyncState }) => {
  const { data: account } = useScopedQuery(getDashboardAccountStatusQuery());
  if (!account?.login || account.cloudPaused || account.signInRequired) return null;
  if (state !== "synced" && state !== "waiting-to-sync" && state !== "first-download-incomplete") return null;
  return <OnlineDevices login={account.login} />;
};
