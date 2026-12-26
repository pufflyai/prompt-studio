import type { BetterAuthOptions } from "better-auth";
import { lte, sql } from "drizzle-orm";
import { verifiedAddress } from "./admission-policy";
import type { ManagerAuthConfig } from "./auth-config";
import type { connectManager } from "./database";
import { githubProvider } from "./github-provider";
import { googleIdentityClaims } from "./schema";

export const socialProviders = (
  config: ManagerAuthConfig,
  connection: ReturnType<typeof connectManager>,
): BetterAuthOptions["socialProviders"] => ({
  github: config.github ? githubProvider(config.github, connection.db) : undefined,
  google:
    config.googleClientId && config.googleClientSecret
      ? {
          clientId: config.googleClientId,
          clientSecret: config.googleClientSecret,
          async mapProfileToUser(profile) {
            const issuedAt = profile.iat;
            if (!Number.isInteger(issuedAt) || !profile.sub) return {};
            const email = verifiedAddress.safeParse(profile.email);
            const verifiedEmail = profile.email_verified === true && email.success ? email.data : null;
            // An older provider token cannot roll back the invitation identity. A conflict at the
            // same provider timestamp requires fresh sign-in before either address can accept.
            await connection.db
              .insert(googleIdentityClaims)
              .values({ subject: profile.sub, issuedAt, verifiedEmail })
              .onConflictDoUpdate({
                target: googleIdentityClaims.subject,
                set: {
                  issuedAt,
                  verifiedEmail: sql`case
                  when ${googleIdentityClaims.issuedAt} = ${issuedAt}
                    and ${googleIdentityClaims.verifiedEmail} is distinct from ${verifiedEmail}
                  then null
                  else ${verifiedEmail}
                end`,
                },
                setWhere: lte(googleIdentityClaims.issuedAt, issuedAt),
              });
            return {};
          },
        }
      : undefined,
  microsoft: config.microsoft
    ? {
        ...config.microsoft,
        tenantId: "common",
        disableDefaultScope: true,
        scope: ["openid", "profile", "email"],
        disableProfilePhoto: true,
      }
    : undefined,
});
