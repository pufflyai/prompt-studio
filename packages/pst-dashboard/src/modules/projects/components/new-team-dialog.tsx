import { Button, Input, Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createTeam } from "@/shared/cloud/create-team";

interface NewTeamDialogProps {
  login: DeviceLogin;
  onCreated: (teamId: string) => void;
  /** Set when the Cloud service has payments. The person's own team needs their own subscription. */
  onNeedsPayment?: (teamId: string) => void;
  onClose: () => void;
}

export const NewTeamDialog = ({ login, onCreated, onNeedsPayment, onClose }: NewTeamDialogProps) => {
  const { t } = useTranslation("projects");
  const [name, setName] = useState("");
  const create = useMutation({
    networkMode: "always",
    mutationFn: () => createTeam(login, name),
    onSuccess(team) {
      if (!team.features.relay && !onNeedsPayment) return;
      (team.features.relay ? onCreated : onNeedsPayment)?.(team.accountId);
      onClose();
    },
  });
  const cancel = t("cloudPlace.cancel", { defaultValue: "Cancel" });
  return (
    <Dialog.Root
      open
      size="sm"
      placement="center"
      closeOnInteractOutside={!create.isPending}
      onOpenChange={({ open }) => !open && !create.isPending && onClose()}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content asChild>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim() && !create.isPending && !create.data) create.mutate();
              }}
            >
              <Dialog.Header>
                <Dialog.Title>{t("cloudPlace.newTeamTitle", { defaultValue: "New team" })}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="sm">
                  {create.data ? (
                    <Text role="status">
                      {t("cloudPlace.teamWithoutAccess", {
                        defaultValue: "{{name}} is ready, but Cloud access is not enabled for it yet.",
                        name: create.data.name,
                      })}
                    </Text>
                  ) : (
                    <Input
                      autoFocus
                      aria-label={t("cloudPlace.teamName", { defaultValue: "Team name" })}
                      placeholder={t("cloudPlace.teamName", { defaultValue: "Team name" })}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                  {create.error && <AlertMessage compact status="error" title={create.error.message} />}
                </Stack>
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" disabled={create.isPending} onClick={onClose}>
                  {create.data ? t("cloudPlace.close", { defaultValue: "Close" }) : cancel}
                </Button>
                {!create.data && (
                  <Button type="submit" size="sm" variant="primary" loading={create.isPending} disabled={!name.trim()}>
                    {t("cloudPlace.createTeam", { defaultValue: "Create team" })}
                  </Button>
                )}
              </Dialog.Footer>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
