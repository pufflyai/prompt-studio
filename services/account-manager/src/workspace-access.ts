import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";
import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { digestCredential } from "./credential";
import type { ManagerDatabase } from "./database";
import { DeviceAccessDenied } from "./renewal-errors";
import { accounts, devices } from "./schema";

const tokenType = "pstdio-workspace-access";
const lifetimeSeconds = 300;
const claims = z.object({
  sub: identitySchema,
  deviceId: identitySchema,
  deviceBinding: z.string().regex(/^[0-9a-f]{64}$/),
  tokenType: z.literal(tokenType),
  iat: z.number().int(),
  exp: z.number().int(),
});

interface WorkspaceAccessOptions {
  database: ManagerDatabase;
  issuer: string;
  audience: string;
  signingSecret: string;
  identifyDevice: (token: string) => Promise<{ accountId: string; deviceId: string }>;
  sign: (payload: Record<string, unknown>) => Promise<{ token: string }>;
  jwks: () => Promise<JSONWebKeySet>;
}

export function createWorkspaceAccess(options: WorkspaceAccessOptions) {
  const { database, issuer, audience, identifyDevice, sign, jwks, signingSecret } = options;
  // A re-enrollment rotates the underlying device credential even when its ID stays the same.
  const bind = (digest: string) => createHmac("sha256", signingSecret).update(`workspaces\0${digest}`).digest("hex");
  const readBinding = async (accountId: string, deviceId: string) => {
    const [device] = await database
      .select({ digest: devices.digest })
      .from(devices)
      .innerJoin(accounts, eq(accounts.id, devices.accountId))
      .where(
        and(
          eq(devices.accountId, accountId),
          eq(devices.id, deviceId),
          isNull(devices.removedAt),
          eq(accounts.state, "active"),
        ),
      );
    return device ? bind(device.digest) : undefined;
  };

  return {
    async issue(credential: string, requestedDevice: string) {
      const current = await identifyDevice(credential);
      if (current.deviceId !== requestedDevice) throw new DeviceAccessDenied();
      const iat = Math.floor(Date.now() / 1000);
      const exp = iat + lifetimeSeconds;
      const deviceBinding = bind(digestCredential(credential));
      const signed = await sign({
        sub: current.accountId,
        deviceId: current.deviceId,
        deviceBinding,
        tokenType,
        iss: issuer,
        aud: audience,
        iat,
        exp,
      });
      if ((await readBinding(current.accountId, current.deviceId)) !== deviceBinding) throw new DeviceAccessDenied();
      return {
        workspace_api_base_url: audience,
        access_token: signed.token,
        expires_at: new Date(exp * 1000).toISOString(),
      };
    },
    async check(token: string) {
      const keys = createLocalJWKSet(await jwks());
      const verified = await jwtVerify(token, keys, {
        issuer,
        audience,
        algorithms: ["EdDSA"],
        requiredClaims: ["sub", "exp", "iat"],
        maxTokenAge: lifetimeSeconds,
      }).catch(() => {
        throw new DeviceAccessDenied();
      });
      const parsed = claims.safeParse(verified.payload);
      if (!parsed.success) throw new DeviceAccessDenied();
      const { sub, deviceId, deviceBinding, iat, exp } = parsed.data;
      if (exp - iat > lifetimeSeconds) throw new DeviceAccessDenied();
      const current = await readBinding(sub, deviceId);
      if (!current || !timingSafeEqual(Buffer.from(current, "hex"), Buffer.from(deviceBinding, "hex")))
        throw new DeviceAccessDenied();
      return { accountId: sub, deviceId, expiresAt: new Date(exp * 1000).toISOString() };
    },
  };
}
