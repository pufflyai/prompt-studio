import type { DeviceLogin } from "@pstdio/sdk/client";
import { getApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";

/** Everyone in the new team opens every project in it. */
export const createTeam = async (login: DeviceLogin, name: string) => {
  const { accountId, managerOrigin } = login;
  const team = await getApiClient().account.createTeam(
    name.trim(),
    { accountId, managerOrigin },
    { membersOpenAllProjects: true },
  );
  await getDashboardAccountStatusQuery()
    .refresh()
    .catch(() => undefined);
  return team;
};
