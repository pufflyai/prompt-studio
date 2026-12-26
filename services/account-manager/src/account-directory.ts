import { and, asc, eq, gt, isNotNull, isNull, max, or, sql } from "drizzle-orm";
import { z } from "zod";
import { microsoftProfile } from "./account-profile";
import type { ManagerAuthConfig } from "./auth-config";
import { account, user } from "./auth-schema";
import type { ManagerDatabase } from "./database";
import { microsoftIssuerSchema } from "./microsoft-provider";
import { githubIssuer, googleIssuer } from "./provider-identity";
import { accounts, devices, githubProfiles } from "./schema";

const pageSize = 50;

// Only return display fields. In particular, Microsoft's stored email is a
// synthetic identifier and its original claims must stay inside the manager.
export function createDirectoryReader(db: ManagerDatabase, config: ManagerAuthConfig) {
  const operators = new Set(config.directoryAccounts);
  return (operator: string, cursor: string) =>
    operators.has(operator) ? accountDirectory(db, cursor, config.microsoft?.clientId) : null;
}

async function accountDirectory(db: ManagerDatabase, cursor: string, clientId?: string) {
  const github = eq(accounts.ownerIssuer, githubIssuer);
  const google = eq(accounts.ownerIssuer, googleIssuer);
  const microsoft = sql`${accounts.ownerIssuer} like 'https://login.microsoftonline.com/%/v2.0'`;
  const rows = await db
    .select({
      id: accounts.id,
      state: accounts.state,
      issuer: accounts.ownerIssuer,
      subject: accounts.ownerSubject,
      createdAt: user.createdAt,
      email: user.email,
      githubEmail: githubProfiles.email,
      image: user.image,
      verified: user.emailVerified,
      microsoftToken: sql<string | null>`case when ${microsoft} then ${account.idToken} end`,
      lastSeenAt: max(devices.lastSeenAt),
    })
    .from(accounts)
    .leftJoin(
      account,
      or(
        and(github, eq(account.providerId, "github"), eq(account.accountId, accounts.ownerSubject)),
        and(google, eq(account.providerId, "google"), eq(account.accountId, accounts.ownerSubject)),
        and(
          microsoft,
          eq(account.providerId, "microsoft"),
          eq(account.accountId, sql`split_part(${accounts.ownerIssuer},'/',4) || ':' || ${accounts.ownerSubject}`),
        ),
      ),
    )
    .leftJoin(githubProfiles, and(github, eq(githubProfiles.subject, accounts.ownerSubject)))
    .leftJoin(user, eq(user.id, account.userId))
    .leftJoin(devices, and(eq(devices.accountId, accounts.id), isNull(devices.removedAt)))
    .where(and(isNotNull(accounts.ownerIssuer), gt(accounts.id, cursor)))
    .groupBy(accounts.id, user.id, account.id, githubProfiles.subject)
    .orderBy(asc(accounts.id))
    .limit(pageSize + 1);
  const items = rows.slice(0, pageSize).map((row) => {
    const { id, state, issuer, subject, createdAt, lastSeenAt } = row;
    let provider = "Other";
    let email: string | null = null;
    if (issuer === githubIssuer) {
      provider = "GitHub";
      email = row.githubEmail;
    } else if (issuer === googleIssuer) {
      provider = "Google";
      if (row.verified && z.email().safeParse(row.email).success) email = row.email;
    } else if (issuer && microsoftIssuerSchema.safeParse(issuer).success) {
      provider = "Microsoft";
      if (clientId && subject && row.microsoftToken)
        email = microsoftProfile(row.microsoftToken, issuer, subject, clientId)?.email ?? null;
    }
    const avatarUrl =
      issuer === googleIssuer &&
      row.image &&
      row.image.length <= 2048 &&
      /^https:\/\/lh[0-9]\.googleusercontent\.com\/[a-zA-Z0-9_=/.-]+$/.test(row.image)
        ? row.image
        : null;
    return { id, state, provider, email, avatarUrl, createdAt, lastSeenAt };
  });
  return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.id : null };
}
