import { Button, CloseButton, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { DeviceLogin } from "@pstdio/sdk/client";
import { AlertMessage, ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { SeatsDialog } from "@/shared/cloud/seats-dialog";
import { boughtSeats, useBilling } from "@/shared/cloud/use-billing";

interface InviteDialogProps {
  login: DeviceLogin;
  team: { id: string; name: string };
  /** The project that opens for the person who joins. */
  projectId: string;
  /** Cloud still moves the project to the team. A link made now could not open it. */
  moving: boolean;
  onClose: () => void;
}

/** Cloud shows a link only once, so each opening of this dialog makes one. Links that were sent keep working. */
export const InviteDialog = ({ login, team, projectId, moving, onClose }: InviteDialogProps) => {
  const { t, i18n } = useTranslation("projects");
  const runtime = getRuntimeCollections();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState<string>();
  const { data: plan } = useBilling(login);
  const [addingSeats, setAddingSeats] = useState(false);
  const pays = plan?.state === "active" || plan?.state === "late";
  const seats = pays ? boughtSeats(plan) : 0;
  const freeSeats = pays ? Math.max(seats - plan.usedSeats, 0) : 0;
  const { accountId, managerOrigin } = login;
  const createLink = (reset?: true) =>
    getRuntimeApiClient(runtime).account.writeTeamMembership(
      { op: "inviteLink", accountId: team.id, workbenchId: projectId, reset },
      { accountId, managerOrigin },
    );
  const queryKey = ["team-invite-link", runtime.id, managerOrigin, accountId, team.id, projectId];
  const link = useQuery({
    queryKey,
    queryFn: () => createLink(),
    enabled: !moving,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
  const reset = useMutation({
    mutationFn: () => createLink(true),
    networkMode: "always",
    onSuccess: (created) => queryClient.setQueryData(queryKey, created),
  });
  const copy = useMutation({
    mutationFn: (url: string) => navigator.clipboard.writeText(url),
    networkMode: "always",
    onSuccess: (_result, url) => setCopied(url),
  });
  const url = link.data?.url;
  const isCopied = Boolean(url && copied === url);
  const error = reset.error ?? link.error;
  if (plan && addingSeats)
    return (
      <SeatsDialog
        login={login}
        plan={plan}
        initial={seats + 1}
        // A new link has a place for each free seat.
        onChanged={() => void link.refetch()}
        onClose={() => setAddingSeats(false)}
      />
    );
  return (
    <Dialog.Root open size="sm" placement="center" onOpenChange={({ open }) => !open && onClose()}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>
                {t("invite.title", { defaultValue: "Invite people to {{team}}", team: team.name })}
              </Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label={t("cloudPlace.close", { defaultValue: "Close" })} />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap="sm">
                {moving && !link.data && (
                  <Text role="status" color="fg.muted">
                    {t("invite.moving", { defaultValue: "The project is still moving to the team." })}
                  </Text>
                )}
                <Input
                  readOnly
                  aria-label={t("invite.link", { defaultValue: "Invite link" })}
                  placeholder={link.isFetching ? t("invite.creating", { defaultValue: "Creating a link…" }) : undefined}
                  value={url ?? ""}
                  onFocus={(event) => event.target.select()}
                />
                {link.data && (
                  <Text textStyle="paragraph/S/regular" color="fg.muted">
                    {t("invite.limits", {
                      defaultValue: "Up to {{people}} people can join with this link until {{date}}.",
                      people: link.data.usesLeft,
                      date: new Date(link.data.expiresAt).toLocaleDateString(i18n.language, {
                        day: "numeric",
                        month: "long",
                      }),
                    })}
                  </Text>
                )}
                {pays && (
                  <HStack justify="space-between">
                    <Text textStyle="paragraph/S/regular" color="fg.muted">
                      {t("invite.freeSeats", {
                        defaultValue: "{{free}} of {{seats}} seats are free.",
                        free: freeSeats,
                        seats,
                      })}
                    </Text>
                    {plan.state === "active" && (
                      <Button size="xs" variant="outline" onClick={() => setAddingSeats(true)}>
                        {t("invite.addSeats", { defaultValue: "Add seats" })}
                      </Button>
                    )}
                  </HStack>
                )}
                {error && <AlertMessage compact status="error" title={error.message} />}
                {copy.error && (
                  <AlertMessage
                    compact
                    status="error"
                    title={t("invite.copyFailed", {
                      defaultValue: "Could not copy the link. Select it and copy it yourself.",
                    })}
                  />
                )}
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              {link.error && !link.data ? (
                <Button size="sm" variant="outline" loading={link.isFetching} onClick={() => void link.refetch()}>
                  {t("opening.retry")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!url}
                  loading={reset.isPending}
                  title={t("invite.resetEffect", { defaultValue: "Earlier links of this team stop working" })}
                  onClick={() => reset.mutate()}
                >
                  {t("invite.reset", { defaultValue: "Reset link" })}
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                disabled={!url || reset.isPending}
                onClick={() => url && copy.mutate(url)}
              >
                {isCopied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                {isCopied
                  ? t("invite.copied", { defaultValue: "Copied" })
                  : t("invite.copy", { defaultValue: "Copy link" })}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
