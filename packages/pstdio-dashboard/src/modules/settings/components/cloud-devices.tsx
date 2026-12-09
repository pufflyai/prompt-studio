import { Button, Collapsible, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { AccountDevice, DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, DeleteConfirmationModal, ReadErrorRecovery } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, Laptop, Monitor } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useAccountDevices } from "@/shared/extensions/account-queries";

const CloudDeviceRow = ({ device, refresh }: { device: AccountDevice; refresh(): void }) => {
  const { t } = useTranslation("settings");
  const [name, rename] = useState<string>();
  const [removing, confirmRemove] = useState(false);
  const actions = getRuntimeApiClient(getRuntimeCollections()).account;
  const mutation = useMutation({
    mutationFn: async (change: { name: string } | { remove: true }) => {
      if ("name" in change) await actions.renameDevice(device.id, change.name);
      else await actions.removeDevice(device.id);
    },
    onSuccess: () => {
      rename(undefined);
      refresh();
    },
  });
  const Icon = device.current ? Laptop : Monitor;
  const connectivity = device.online
    ? t("cloud.deviceOnline", { defaultValue: "Online" })
    : t("cloud.deviceOffline", { defaultValue: "Offline" });
  return (
    <Stack gap="xs">
      <HStack gap="sm" flexWrap="wrap">
        <Icon size={16} aria-hidden />
        <Stack gap="2xs" flex="1" minW="0">
          {name === undefined ? (
            <Text textStyle="label/M/regular" overflowWrap="anywhere">
              {device.name}
            </Text>
          ) : (
            <Input
              size="sm"
              aria-label={t("cloud.deviceName", { defaultValue: "Device name" })}
              value={name}
              onChange={(event) => rename(event.currentTarget.value)}
            />
          )}
          <Text textStyle="label/S/regular" color="fg.muted">
            {device.current ? t("cloud.currentDevice", { defaultValue: "This device" }) : connectivity}
          </Text>
        </Stack>
        {name === undefined ? (
          <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => rename(device.name)}>
            {t("cloud.renameDevice", { defaultValue: "Rename" })}
          </Button>
        ) : (
          <HStack gap="xs">
            <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => rename(undefined)}>
              {t("cloud.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              size="sm"
              variant="outline"
              loading={mutation.isPending}
              disabled={!name.trim()}
              onClick={() => mutation.mutate({ name: name.trim() })}
            >
              {t("cloud.save", { defaultValue: "Save" })}
            </Button>
          </HStack>
        )}
        {!device.current && name === undefined && (
          <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => confirmRemove(true)}>
            {t("cloud.removeDevice", { defaultValue: "Remove" })}
          </Button>
        )}
      </HStack>
      {mutation.error && !removing && <AlertMessage compact status="error" title={mutation.error.message} />}
      {removing && (
        <DeleteConfirmationModal
          open
          confirmDisabled={mutation.isPending}
          onClose={() => confirmRemove(false)}
          onDelete={async () => {
            await mutation.mutateAsync({ remove: true });
          }}
          headline={t("cloud.confirmRemoveDevice", { defaultValue: "Remove {{name}}?", name: device.name })}
          notificationText={t("cloud.removeDeviceEffect", {
            defaultValue: "This device will need to sign in again to sync.",
          })}
          buttonText={t("cloud.removeDevice", { defaultValue: "Remove" })}
        >
          {mutation.error && <AlertMessage compact status="error" title={mutation.error.message} />}
        </DeleteConfirmationModal>
      )}
    </Stack>
  );
};

const CloudDeviceList = ({ login }: { login: DeviceLogin }) => {
  const { t } = useTranslation("settings");
  const devices = useAccountDevices(login);
  return (
    <Stack gap="sm" py="sm">
      {devices.loading && <Text role="status">{t("cloud.loadingDevices", { defaultValue: "Loading devices" })}</Text>}
      {devices.error && (
        <ReadErrorRecovery
          title={devices.error.message}
          retry={devices.refresh}
          retryLabel={t("runtimeSettings.retry")}
        />
      )}
      {devices.data?.map((device) => (
        <CloudDeviceRow key={device.id} device={device} refresh={devices.refresh} />
      ))}
    </Stack>
  );
};

export const CloudDevices = ({ login }: { login: DeviceLogin }) => {
  const { t } = useTranslation("settings");
  return (
    <Collapsible.Root lazyMount unmountOnExit>
      <Collapsible.Trigger asChild>
        <Button variant="ghost">
          <ChevronDown size={16} />
          {t("cloud.devices", { defaultValue: "Your devices" })}
        </Button>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <CloudDeviceList login={login} />
      </Collapsible.Content>
    </Collapsible.Root>
  );
};
