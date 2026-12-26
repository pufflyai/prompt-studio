import { github } from "better-auth/social-providers";
import { z } from "zod";
import { verifiedAddress } from "./admission-policy";
import type { ManagerAuthConfig } from "./auth-config";
import type { ManagerDatabase } from "./database";
import { githubId } from "./github-id";
import { githubProfiles } from "./schema";

const activeMembership = z.object({
  state: z.literal("active"),
  organization: z.object({ login: z.string(), id: z.number().int().positive() }),
});

async function isActiveMember(accessToken: string, organization: string, organizationId: string) {
  // Use the same user token that identified the account. Pending invitations confer no access.
  try {
    const response = await fetch(`https://api.github.com/user/memberships/orgs/${organization}`, {
      headers: { authorization: `Bearer ${accessToken}`, "user-agent": "Prompt-Studio" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const membership = activeMembership.safeParse(await response.json());
    if (
      !membership.success ||
      String(membership.data.organization.id) !== organizationId ||
      membership.data.organization.login.toLowerCase() !== organization.toLowerCase()
    )
      return false;
    return true;
  } catch {
    return false;
  }
}

export function githubProvider(
  { clientId, clientSecret, organization, organizationId, userIds }: NonNullable<ManagerAuthConfig["github"]>,
  db: ManagerDatabase,
) {
  const provider = github({ clientId, clientSecret });
  return {
    clientId,
    clientSecret,
    scope: organization ? ["read:org"] : [],
    async getUserInfo(token: Parameters<typeof provider.getUserInfo>[0]) {
      if (!token.accessToken) return null;
      const info = await provider.getUserInfo(token).catch(() => null);
      if (!info?.user.emailVerified || !Number.isSafeInteger(info.data.id) || !info.data.login) return null;
      const email = verifiedAddress.safeParse(info.user.email);
      const id = String(info.data.id);
      if (!email.success || !githubId.safeParse(id).success || (userIds && !userIds.includes(id))) return null;
      if (organization) {
        if (!organizationId || !(await isActiveMember(token.accessToken, organization, organizationId))) return null;
      }
      const fields = { email: email.data, login: info.data.login };
      await db
        .insert(githubProfiles)
        .values({ subject: id, ...fields })
        .onConflictDoUpdate({ target: githubProfiles.subject, set: fields });
      // Better Auth requires a unique address. Keep Google and GitHub identities independent.
      return {
        ...info,
        user: { ...info.user, name: info.data.login, email: `${id}@github.invalid`, emailVerified: false },
      };
    },
  };
}
