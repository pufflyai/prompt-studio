import { and, eq } from "drizzle-orm";
import { decodeJwt } from "jose";
import { z } from "zod";
import { account, user } from "./auth-schema";
import type { ManagerDatabase } from "./database";
import { microsoftIssuerSchema } from "./microsoft-provider";
import { githubIssuer, googleIssuer, readProviderIdentity } from "./provider-identity";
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
    return readProviderProfile(db, owner.ownerIssuer, owner.ownerSubject, clientId);
  };

async function readProviderProfile(
  db: Pick<ManagerDatabase, "select">,
  issuer: string | null,
  subject: string,
  clientId: string | undefined,
) {
  if (issuer === githubIssuer) {
    const [profile] = await db
      .select({ email: githubProfiles.email })
      .from(githubProfiles)
      .where(eq(githubProfiles.subject, subject));
    return profile;
  }
  if (issuer === googleIssuer) return readGoogleProfile(db, subject);
  if (!issuer || !clientId || !microsoftIssuerSchema.safeParse(issuer).success) return undefined;
  const tenant = new URL(issuer).pathname.split("/")[1];
  const [provider] = await db
    .select({ idToken: account.idToken })
    .from(account)
    .where(and(eq(account.providerId, "microsoft"), eq(account.accountId, `${tenant}:${subject}`)));
  if (!provider?.idToken) return undefined;
  return microsoftProfile(provider.idToken, issuer, subject, clientId);
}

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

// Opening a preview must never provision a new account or enroll a browser as a device.
export function previewAccount(
  db: ManagerDatabase,
  clientId: string | undefined,
  readSession: (headers: Headers) => Promise<{ user: { id: string } } | null>,
) {
  return async (headers: Headers) => {
    const session = await readSession(headers);
    if (!session) return null;
    const identity = await readProviderIdentity(db, session.user.id);
    if (!identity) return { provider: null, id: null };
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
    return {
      provider: identity.provider,
      id: owner?.id,
      profile: () => readProviderProfile(db, identity.issuer, identity.subject, clientId),
    };
  };
}
