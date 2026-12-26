import type { BetterAuthOptions } from "better-auth";
import { z } from "zod";

export const verifiedAddress = z.string().trim().toLowerCase().pipe(z.email().max(254));
const directoryId = z.string().trim().toLowerCase().pipe(z.guid());
export const admissionList = z
  .array(
    z.union([
      z.strictObject({ email: verifiedAddress }),
      z.strictObject({ microsoft: z.strictObject({ tenantId: directoryId, objectId: directoryId }) }),
    ]),
  )
  .min(1);

export function signInPolicy(allowlist: z.output<typeof admissionList> | undefined, githubIds?: string[]) {
  if (!allowlist) return undefined;
  return {
    validateUserInfo({ source }) {
      const oauth = source.method === "oauth" ? source.oauth : undefined;
      const profile = oauth?.profile;
      if (oauth?.providerId === "github" && githubIds?.includes(String(profile?.id))) return;
      if (oauth?.providerId === "google" && profile?.email_verified === true) {
        const email = verifiedAddress.safeParse(profile.email);
        if (email.success && allowlist.some((entry) => "email" in entry && entry.email === email.data)) return;
      }
      if (
        oauth?.providerId === "microsoft" &&
        profile?.tid &&
        profile.oid &&
        allowlist.some(
          (entry) =>
            "microsoft" in entry &&
            entry.microsoft.tenantId === profile.tid &&
            entry.microsoft.objectId === profile.oid,
        )
      )
        return;
      return { error: "access_denied", errorDescription: "This account cannot sign in to this Cloud deployment." };
    },
  } satisfies NonNullable<BetterAuthOptions["user"]>;
}
