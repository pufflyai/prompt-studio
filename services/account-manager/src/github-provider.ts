import { github } from "better-auth/social-providers";
import { z } from "zod";
import type { ManagerAuthConfig } from "./auth-config";

const activeMembership = z.object({
  state: z.literal("active"),
  organization: z.object({ login: z.string() }),
});

export function githubProvider({
  clientId,
  clientSecret,
  organization,
  userIds,
}: NonNullable<ManagerAuthConfig["github"]>) {
  const provider = github({ clientId, clientSecret });
  return {
    clientId,
    clientSecret,
    scope: organization ? ["read:org"] : [],
    async getUserInfo(token: Parameters<typeof provider.getUserInfo>[0]) {
      if (!token.accessToken) return null;
      const info = await provider.getUserInfo(token).catch(() => null);
      if (!info?.user.emailVerified || !info.user.email) return null;
      const id = String(info.data.id);
      if (!/^[1-9]\d*$/.test(id) || (userIds && !userIds.includes(id))) return null;
      if (!organization) return info;
      // Use the same user token that identified the account. Pending invitations confer no access.
      try {
        const response = await fetch(`https://api.github.com/user/memberships/orgs/${organization}`, {
          headers: { authorization: `Bearer ${token.accessToken}`, "user-agent": "Prompt-Studio" },
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return null;
        const membership = activeMembership.safeParse(await response.json());
        return membership.success && membership.data.organization.login.toLowerCase() === organization.toLowerCase()
          ? info
          : null;
      } catch {
        return null;
      }
    },
  };
}
