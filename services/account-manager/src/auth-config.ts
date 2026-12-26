import { teamInviteRecipientSchema } from "pst-sync-contracts";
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
export const serviceToken = z
  .string()
  .min(32)
  .regex(/^[A-Za-z0-9._~+/-]+=*$/);
const schema = z
  .strictObject({
    databaseUrl: z.string().min(1),
    databasePoolMax: z.number().int().min(1).max(100).optional(),
    origin,
    audience: origin,
    workspaceApiBaseUrl: origin.optional(),
    previewServiceToken: serviceToken.optional(),
    directoryAccounts: z.array(z.string().min(1)).optional(),
    secret: z.string().min(32),
    projectDeletionRelayToken: serviceToken.optional(),
    googleClientId: z.string().min(1).optional(),
    googleClientSecret: z.string().min(1).optional(),
    github: z
      .strictObject({
        clientId: z.string().trim().min(1),
        clientSecret: z.string().trim().min(1),
        organization: z
          .string()
          .regex(/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i)
          .optional(),
        userIds: z
          .array(z.string().regex(/^[1-9]\d*$/))
          .min(1)
          .optional(),
      })
      .optional(),
    signInAllowlist: z.array(teamInviteRecipientSchema).min(1).optional(),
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
  .refine(
    ({ googleClientId, googleClientSecret, github }) =>
      Boolean(googleClientId) === Boolean(googleClientSecret) && Boolean(googleClientId || github),
  )
  .refine(({ github, signInAllowlist }) => !github || !signInAllowlist || !!github.userIds)
  .refine((value) => value.sessionUpdateAgeSeconds < value.sessionLifetimeSeconds)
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
