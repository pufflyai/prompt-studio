import { and, eq } from "drizzle-orm";
import { decodeJwt } from "jose";
import { z } from "zod";
import { account, user } from "./auth-schema";
import type { ManagerDatabase } from "./database";
import { microsoftIssuerSchema } from "./microsoft-provider";
import { githubIssuer, googleIssuer } from "./provider-identity";
import { accounts, githubProfiles } from "./schema";

const readGoogleProfile = async (db: Pick<ManagerDatabase, "select">, subject: string) => {
  const [profile] = await db
    .select({ email: user.email, verified: user.emailVerified })
    .from(account)
    .innerJoin(user, eq(account.userId, user.id))
    .where(and(eq(account.providerId, "google"), eq(account.accountId, subject)));
  const email = z.email().safeParse(profile?.email);
  return profile?.verified && email.success ? { email: email.data } : undefined;
};

/** Display metadata only. Account ownership and feature grants never use these mutable claims. */
export const createAccountProfileReader =
  (clientId: string | undefined) => async (db: Pick<ManagerDatabase, "select">, accountId: string) => {
    const [owner] = await db.select().from(accounts).where(eq(accounts.id, accountId));
    if (!owner?.ownerSubject) return undefined;
    if (owner.ownerIssuer === githubIssuer) {
      const [profile] = await db
        .select({ email: githubProfiles.email })
        .from(githubProfiles)
        .where(eq(githubProfiles.subject, owner.ownerSubject));
      return profile;
    }
    if (owner.ownerIssuer === googleIssuer) return readGoogleProfile(db, owner.ownerSubject);
    if (!clientId || !microsoftIssuerSchema.safeParse(owner.ownerIssuer).success) return undefined;
    const tenant = new URL(owner.ownerIssuer!).pathname.split("/")[1];
    const [provider] = await db
      .select({ idToken: account.idToken })
      .from(account)
      .where(and(eq(account.providerId, "microsoft"), eq(account.accountId, `${tenant}:${owner.ownerSubject}`)));
    if (!provider?.idToken) return undefined;
    return microsoftProfile(provider.idToken, owner.ownerIssuer!, owner.ownerSubject, clientId);
  };

export function microsoftProfile(token: string, issuer: string, subject: string, clientId: string) {
  try {
    // The provider validated this token before storage. Read it only for display, bound to its original owner.
    const profile = decodeJwt(token);
    if (profile.iss !== issuer || profile.sub !== subject || profile.aud !== clientId) return undefined;
    for (const candidate of [profile.email, profile.preferred_username]) {
      const email = z.email().safeParse(candidate);
      if (email.success) return { email: email.data };
    }
  } catch {
    // Missing profile data must not prevent an otherwise valid device from using its account.
  }
  return undefined;
}
