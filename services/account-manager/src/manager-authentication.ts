import { timingSafeEqual } from "node:crypto";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { bearer } from "better-auth/plugins/bearer";
import { jwt } from "better-auth/plugins/jwt";
import { oneTimeToken } from "better-auth/plugins/one-time-token";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import { type AccountSignInProvider, identitySchema, teamInviteEmailSchema } from "pst-sync-contracts";
import { createDirectoryReader } from "./account-directory";
import { createAccountProfileReader } from "./account-profile";
import { type ManagerAuthConfig, parseManagerAuthConfig } from "./auth-config";
import * as authSchema from "./auth-schema";
import { digestCredential } from "./credential";
import { connectManager } from "./database";
import { createDeviceAccess, createDeviceLogin, createPersonalAccountAccess } from "./device-access";
import { findDeviceAccess } from "./devices";
import { githubProvider } from "./github-provider";
import { admitsManagedHost } from "./managed-host-admission";
import type { ManagedPackageObjects } from "./managed-package-objects";
import { microsoftSignIn } from "./microsoft-provider";
import { type NativeLoginAttempt, nativeApprovalId, nativeLoginApproval } from "./native-login-approval";
import { acknowledgeProjectDeletion, listProjectDeletionJobs } from "./project-deletion";
import { previewAccount, readProviderIdentity } from "./provider-identity";
import { EnvironmentAccessDenied, EnvironmentAccessFailure } from "./renewal-errors";
import { accounts, devices, googleIdentityClaims, microsoftIdentityClaims } from "./schema";
import { acceptTeamInvitation, inspectTeamInvitation, teamInvitationProvider } from "./team-invitations";
import { createTeamManagedExtensions } from "./team-managed-extensions";
import { canPublishForTeam, prepareTeamPublicationGrant, sameDeviceAccess } from "./team-publication-access";
import { lockAccount, withAccountTransaction } from "./transactions";
import { createWorkspaceAccess } from "./workspace-access";

const signInPolicy = (allowlist: ManagerAuthConfig["signInAllowlist"]) => {
  if (!allowlist) return undefined;
  return {
    validateUserInfo({ source }) {
      const oauth = source.method === "oauth" ? source.oauth : undefined;
      const profile = oauth?.profile;
      // A configured global list also requires explicit GitHub IDs, checked by githubProvider.
      if (oauth?.providerId === "github") return;
      if (oauth?.providerId === "google" && profile?.email_verified === true) {
        const email = teamInviteEmailSchema.safeParse(profile.email);
        if (email.success && allowlist.some((entry) => entry.email === email.data)) return;
      }
      if (oauth?.providerId === "microsoft" && profile?.tid && profile.oid) {
        if (
          allowlist.some(({ microsoft }) => microsoft?.tenantId === profile.tid && microsoft?.objectId === profile.oid)
        )
          return;
      }
      return { error: "access_denied", errorDescription: "This account cannot sign in to this Cloud deployment." };
    },
  } satisfies NonNullable<BetterAuthOptions["user"]>;
};

const socialProviders = (
  config: ManagerAuthConfig,
  connection: ReturnType<typeof connectManager>,
): BetterAuthOptions["socialProviders"] => ({
  github: config.github ? githubProvider(config.github) : undefined,
  google:
    config.googleClientId && config.googleClientSecret
      ? {
          clientId: config.googleClientId,
          clientSecret: config.googleClientSecret,
          async mapProfileToUser(profile) {
            const issuedAt = profile.iat;
            if (!Number.isInteger(issuedAt) || !profile.sub) return {};
            const email = teamInviteEmailSchema.safeParse(profile.email);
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

export const createManagerAuthentication = (input: ManagerAuthConfig, objects?: ManagedPackageObjects) => {
  const config = parseManagerAuthConfig(input);
  const connection = connectManager(config.databaseUrl, config.databasePoolMax);
  const rememberDirectoryClaim: Parameters<typeof microsoftSignIn>[1] = async (claim) => {
    const [stored] = await connection.db
      .insert(microsoftIdentityClaims)
      .values(claim)
      .onConflictDoUpdate({
        target: [microsoftIdentityClaims.issuer, microsoftIdentityClaims.subject],
        set: { objectId: claim.objectId },
        setWhere: eq(microsoftIdentityClaims.objectId, claim.objectId),
      })
      .returning({ objectId: microsoftIdentityClaims.objectId });
    return stored !== undefined;
  };
  const auth = betterAuth({
    // Better Auth adds /api/auth only to a bare origin, so name the full path for addresses with a path.
    baseURL: `${config.origin}/api/auth`,
    secret: config.secret,
    database: drizzleAdapter(connection.db, { provider: "pg", schema: authSchema }),
    socialProviders: socialProviders(config, connection),
    user: signInPolicy(config.signInAllowlist),
    session: { expiresIn: config.sessionLifetimeSeconds, updateAge: config.sessionUpdateAgeSeconds },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    logger: { disabled: true },
    disabledPaths: ["/token"],
    plugins: [
      ...(config.microsoft ? [microsoftSignIn(config.microsoft.clientId, rememberDirectoryClaim)] : []),
      bearer(),
      nativeLoginApproval,
      oneTimeToken({ storeToken: "hashed", disableClientRequest: true }),
      jwt({
        disableSettingJwtHeader: true,
        jwks: { keyPairConfig: { alg: "EdDSA" } },
        jwt: { issuer: config.origin, audience: config.audience, expirationTime: `${config.accessLifetimeSeconds}s` },
      }),
    ],
  });
  const readSession = (headers: Headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } });
  const withPersonalAccount = createPersonalAccountAccess(connection.db, readSession);
  const deviceLogin = createDeviceLogin(withPersonalAccount);
  const devicesAccess = createDeviceAccess(connection.db, createAccountProfileReader(config.microsoft?.clientId));
  const managedExtensions = createTeamManagedExtensions(connection.db, devicesAccess.withTeam, objects);
  const relayDigest = config.projectDeletionRelayToken
    ? Buffer.from(digestCredential(config.projectDeletionRelayToken), "hex")
    : null;
  return {
    readDirectory: createDirectoryReader(connection.db, config),
    countPersonalAccounts: () =>
      connection.db.transaction(async (tx) => {
        await tx.execute(sql`set local statement_timeout = '2s'`);
        return tx.$count(accounts, isNotNull(accounts.ownerIssuer));
      }),
    projectDeletions: {
      enabled: relayDigest !== null,
      authenticate: (token: string) =>
        relayDigest !== null && timingSafeEqual(Buffer.from(digestCredential(token), "hex"), relayDigest),
      jobs: () => listProjectDeletionJobs(connection.db),
      acknowledge: (input: Parameters<typeof acknowledgeProjectDeletion>[1]) =>
        acknowledgeProjectDeletion(connection.db, input),
    },
    handler: auth.handler,
    // The relay origin comes from the manager's own configuration, never from the client.
    loginDevice: async (headers: Headers, input: unknown) => ({
      ...(await deviceLogin(headers, input)),
      relayOrigin: config.audience,
    }),
    devices: devicesAccess,
    previewAccount: previewAccount(connection.db, readSession),
    workspaceAccess: config.workspaceApiBaseUrl
      ? createWorkspaceAccess({
          database: connection.db,
          config,
          audience: config.workspaceApiBaseUrl,
          identifyDevice: devicesAccess.identity,
          sign: (payload) => auth.api.signJWT({ body: { payload } }),
          jwks: () => auth.api.getJwks(),
        })
      : undefined,
    managedExtensions,
    teamInvitation: {
      provider: (secret: string) => teamInvitationProvider(connection.db, secret),
      inspect: (headers: Headers, secret: string) =>
        withPersonalAccount(headers, (transaction, userId) => inspectTeamInvitation(transaction, userId, secret)),
      accept: (headers: Headers, secret: string) =>
        withPersonalAccount(headers, (transaction, userId) => acceptTeamInvitation(transaction, userId, secret)),
    },
    supportsSignIn: (provider: AccountSignInProvider) =>
      provider === "google" ? !!config.googleClientId : !!config[provider],
    nativeLogin: (provider: AccountSignInProvider, callbackURL: string, errorCallbackURL: string) =>
      auth.api.signInSocial({ body: { provider, callbackURL, errorCallbackURL }, asResponse: true }),
    async nativeCode(headers: Headers, attempt: NativeLoginAttempt) {
      const session = await readSession(headers);
      if (!session) throw new Error("Sign-in session unavailable");
      const identity = await readProviderIdentity(connection.db, session.user.id);
      if (identity?.provider !== attempt.provider) throw new Error("Sign-in provider did not match");
      const { internalAdapter } = await auth.$context;
      const approval = await internalAdapter.consumeVerificationValue(nativeApprovalId(session.session.id, attempt));
      if (!approval) throw new Error("Native sign-in approval unavailable");
      return auth.api.generateOneTimeToken({ headers });
    },
    jwks: () => auth.api.getJwks(),
    async publisherIdentity(token: string) {
      const { accountId } = await devicesAccess.devices(token);
      const iat = Math.floor(Date.now() / 1000);
      const signed = await auth.api.signJWT({
        body: {
          payload: {
            sub: accountId,
            tokenType: "pstdio-publisher-identity",
            iat,
            exp: iat + 300,
            iss: config.origin,
            aud: "pstdio-extension-publishing",
          },
        },
      });
      // A revoked device must not receive a token prepared while revocation was in flight.
      const current = await devicesAccess.devices(token);
      if (current.accountId !== accountId) throw new EnvironmentAccessDenied();
      return { token: signed.token, expiresAt: new Date((iat + 300) * 1000).toISOString(), issuer: config.origin };
    },
    async renew(token: string, workbenchId: string, accountId?: string, grantId?: string, managedHost = false) {
      identitySchema.parse(workbenchId);
      let category: "database" | "signing" = "database";
      try {
        const access = await findDeviceAccess(connection.db, token, workbenchId, accountId);
        if (!access || access.grantId !== grantId) throw new EnvironmentAccessDenied();
        const publication = await prepareTeamPublicationGrant(connection.db, access, token, managedHost);
        const iat = Math.floor(Date.now() / 1000);
        const exp = iat + config.accessLifetimeSeconds;
        category = "signing";
        // Signing reads its key through the pool. Never hold a transaction's connection while it waits.
        const signed = await auth.api.signJWT({
          body: {
            payload: {
              tokenType: "pstdio-environment-access",
              accountId: access.accountId,
              userId: access.userId,
              ...(publication && { publication }),
              workbenchId: access.workbenchId,
              environmentId: access.deviceId,
              sub: access.deviceId,
              iat,
              exp,
            },
          },
        });
        category = "database";
        await withAccountTransaction(connection.db, access.userId, async (transaction) => {
          if (access.accountId !== access.userId) await lockAccount(transaction, access.accountId);
          const current = await findDeviceAccess(transaction, token, workbenchId, accountId);
          if (
            !sameDeviceAccess(access, current) ||
            (publication && (await canPublishForTeam(transaction, current)) !== publication.canWrite)
          )
            throw new EnvironmentAccessDenied();
          if (
            access.accountId !== access.userId &&
            !(await admitsManagedHost(transaction, access.accountId, managedHost))
          )
            throw new EnvironmentAccessDenied();
          await transaction
            .update(devices)
            .set({ lastSeenAt: sql`clock_timestamp()` })
            .where(and(eq(devices.accountId, access.userId), eq(devices.id, access.deviceId)));
        });
        category = "signing";
        if (Date.now() >= exp * 1000) throw new Error("Prepared access expired before issuance");
        return {
          token: signed.token,
          expiresAt: new Date(exp * 1000).toISOString(),
          ...(publication && { canPublish: publication.canWrite }),
        };
      } catch (error) {
        if (error instanceof EnvironmentAccessDenied) throw error;
        throw new EnvironmentAccessFailure(category);
      }
    },
    close: async () => {
      await managedExtensions.close();
      await connection.close();
    },
  };
};
