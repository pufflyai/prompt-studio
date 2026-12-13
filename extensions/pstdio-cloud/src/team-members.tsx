import { Stack, Text } from "@chakra-ui/react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { useTeamAdministration } from "./team-administration";
import { TeamPeople } from "./team-people";

export const TeamMembers = () => {
  const admin = useTeamAdministration()!;
  const { t } = useCloudContext();
  return (
    <Stack h="full" minH="0" gap="0">
      {admin.failure && (
        <CloudError
          inline
          message={admin.failure}
          action={
            <Button size="sm" disabled={admin.busy} onClick={admin.retry}>
              {t("actions.retry", "Retry")}
            </Button>
          }
        />
      )}
      {admin.members ? (
        <TeamPeople
          members={admin.members}
          userId={admin.login.accountId}
          owner={admin.team.role === "owner"}
          busy={admin.busy}
          remove={admin.remove}
          transfer={admin.transfer}
        />
      ) : (
        !admin.failure && <Text role="status">{t("members.loading", "Loading members…")}</Text>
      )}
    </Stack>
  );
};
