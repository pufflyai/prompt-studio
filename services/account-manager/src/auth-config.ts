import { teamInviteEmailSchema } from "pstdio-sync-contracts";
import { z } from "zod";

// A service address may include a path, such as https://base.prompt.studio/accounts.
const origin = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  })
  .transform((value) => new URL(value).href.replace(/\/+$/, ""));
const seconds = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER / 1000);
const schema = z
  .strictObject({
    databaseUrl: z.string().min(1),
    databasePoolMax: z.number().int().min(1).max(100).optional(),
    origin,
    audience: origin,
    workspaceApiBaseUrl: origin.optional(),
    secret: z.string().min(32),
    projectDeletionRelayToken: z
      .string()
      .min(32)
      .regex(/^[A-Za-z0-9._~+/-]+=*$/)
      .optional(),
    googleClientId: z.string().min(1),
    googleClientSecret: z.string().min(1),
    allowedGoogleSignInEmails: z.array(teamInviteEmailSchema).min(1).optional(),
    microsoft: z
      .strictObject({
        clientId: z.uuid(),
        clientSecret: z.string().min(1),
      })
      .optional(),
    sessionLifetimeSeconds: seconds,
    sessionUpdateAgeSeconds: seconds,
    accessLifetimeSeconds: seconds,
  })
  .refine((value) => value.sessionUpdateAgeSeconds < value.sessionLifetimeSeconds)
  .refine(({ allowedGoogleSignInEmails, microsoft }) => !allowedGoogleSignInEmails || !microsoft)
  .refine(
    ({ workspaceApiBaseUrl, origin, audience }) =>
      workspaceApiBaseUrl === undefined || (workspaceApiBaseUrl !== origin && workspaceApiBaseUrl !== audience),
  );

export type ManagerAuthConfig = z.input<typeof schema>;
export const parseManagerAuthConfig = (input: ManagerAuthConfig) => {
  const result = schema.safeParse(input);
  if (!result.success) throw new Error("Invalid authentication configuration");
  return result.data;
};
