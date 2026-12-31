import { Button, CloseButton, Input, Stack, Text } from "@chakra-ui/react";
import { type DeviceLogin, PstdioApiError } from "@pstdio/sdk/client";
import { AlertMessage, ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { AddSeats, FreeSeats, NoFreeSeat, useInviteSeats } from "./invite-seats";

interface InviteDialogProps {
  login: DeviceLogin;
  team: { id: string; name: string };
  /** The project that opens for the person who joins. */
  projectId: string;
  /** Cloud still moves the project to the team. A link made now could not open it. */
  moving: boolean;
  onClose: () => void;
}

const LinkLimits = ({ usesLeft, expiresAt }: { usesLeft: number; expiresAt: string }) => {
  const { t, i18n } = useTranslation("projects");
  return (
    <Text textStyle="paragraph/S/regular" color="fg.muted">
      {t("invite.limits", {
        defaultValue: "Up to {{people}} people can join with this link until {{date}}.",
        people: usesLeft,
        date: new Date(expiresAt).toLocaleDateString(i18n.language, { day: "numeric", month: "long" }),
      })}
    </Text>
  );
};

const CopyLabel = ({ copied }: { copied: boolean }) => {
  const { t } = useTranslation("projects");
  return (
    <>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      {copied ? t("invite.copied", { defaultValue: "Copied" }) : t("invite.copy", { defaultValue: "Copy link" })}
    </>
  );
};

/** Cloud shows a link only once, so each opening of this dialog makes one. Links that were sent keep working. */
export const InviteDialog = ({ login, team, projectId, moving, onClose }: InviteDialogProps) => {
  const { t } = useTranslation("projects");
  const runtime = getRuntimeCollections();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState<string>();
  const seats = useInviteSeats(login);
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
  // The service decides, because someone with a seat in another team can still be invited here.
  const full = link.error instanceof PstdioApiError && link.error.status === 402 && !link.data;
  // A new link has a place for each free seat.
  if (seats?.adding) return <AddSeats login={login} seats={seats} onAdded={() => void link.refetch()} />;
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
            {full && seats ? (
              <NoFreeSeat login={login} seats={seats} onClose={onClose} />
            ) : (
              <>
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
                      placeholder={
                        link.isFetching ? t("invite.creating", { defaultValue: "Creating a link…" }) : undefined
                      }
                      value={url ?? ""}
                      onFocus={(event) => event.target.select()}
                    />
                    {link.data && <LinkLimits {...link.data} />}
                    {seats && <FreeSeats seats={seats} />}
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
                    <CopyLabel copied={isCopied} />
                  </Button>
                </Dialog.Footer>
              </>
            )}
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
