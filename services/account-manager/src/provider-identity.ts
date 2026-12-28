import { and, eq } from "drizzle-orm";
import { account } from "./auth-schema";
import type { ManagerDatabase } from "./database";
import { githubId } from "./github-id";
import { microsoftAccountIdentity } from "./microsoft-provider";
import { accounts } from "./schema";

export const googleIssuer = "https://accounts.google.com";
export const githubIssuer = "https://github.com";

export const readProviderIdentity = async (db: ManagerDatabase, userId: string) => {
  const providers = await db
    .select({ key: account.accountId, id: account.providerId })
    .from(account)
    .where(eq(account.userId, userId))
    .limit(2);
  if (providers.length !== 1) return null;
  const [provider] = providers;
  if (provider.id === "github" && githubId.safeParse(provider.key).success)
    return { provider: "github", issuer: githubIssuer, subject: provider.key } as const;
  if (provider.id === "google") return { provider: "google", issuer: googleIssuer, subject: provider.key } as const;
  if (provider.id !== "microsoft") return null;
  const identity = microsoftAccountIdentity(provider.key);
  return identity ? ({ provider: "microsoft", ...identity } as const) : null;
};

// Opening a preview must never provision a new account or enroll a browser as a device.
export function previewAccount(
  db: ManagerDatabase,
  readSession: (headers: Headers) => Promise<{ user: { id: string; email: string } } | null>,
) {
  return async (headers: Headers) => {
    const session = await readSession(headers);
    if (!session) return null;
    const identity = await readProviderIdentity(db, session.user.id);
    const email = session.user.email;
    if (!identity) return { email, provider: null, id: null };
    const [owner] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.ownerIssuer, identity.issuer),
          eq(accounts.ownerSubject, identity.subject),
          eq(accounts.state, "active"),
        ),
      )
      .limit(1);
    return { email, provider: identity.provider, id: owner?.id };
  };
}
