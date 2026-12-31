import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";
import { identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import { digestCredential } from "./credential";
import type { ManagerDatabase } from "./database";
import { previewKeyService } from "./preview-keys";
import { DeviceAccessDenied } from "./renewal-errors";
import { accounts, devices, previewKeys } from "./schema";
import { withAccountTransaction } from "./transactions";
import { previewReference } from "./workspaces/preview-link";

const tokenType = "pstdio-workspace-access";
const viewerType = "pstdio-preview-viewer";
const lifetimeSeconds = 300;
const claims = z.object({
  sub: identitySchema,
  deviceId: identitySchema,
  deviceBinding: z.string().regex(/^[0-9a-f]{64}$/),
  tokenType: z.enum([tokenType, viewerType]),
  previewPath: z.string().min(1).optional(),
  previewDeadline: z.number().int().optional(),
  iat: z.number().int(),
  exp: z.number().int(),
});

interface WorkspaceAccessOptions {
  database: ManagerDatabase;
  config: { origin: string; secret: string; previewServiceToken?: string };
  audience: string;
  identifyDevice: (token: string) => Promise<{ accountId: string; deviceId: string }>;
  sign: (payload: Record<string, unknown>) => Promise<{ token: string }>;
  jwks: () => Promise<JSONWebKeySet>;
}

export function createWorkspaceAccess(options: WorkspaceAccessOptions) {
  const { database, audience, identifyDevice, sign, jwks } = options;
  const { origin: issuer, secret: signingSecret, previewServiceToken } = options.config;
  // A re-enrollment rotates the underlying device credential even when its ID stays the same.
  const bind = (digest: string) => createHmac("sha256", signingSecret).update(`workspaces\0${digest}`).digest("hex");
  const readBinding = async (
    accountId: string,
    deviceId: string,
    reader: Pick<ManagerDatabase, "select"> = database,
  ) => {
    const [device] = await reader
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

  const enrollment = (binding: string) => digestCredential(`preview:${binding}`);
  const verify = async (token: string) => {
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
    if (parsed.data.tokenType === viewerType && (!parsed.data.previewPath || !parsed.data.previewDeadline))
      throw new DeviceAccessDenied();
    if (exp - iat > lifetimeSeconds) throw new DeviceAccessDenied();
    return {
      sub,
      deviceId,
      deviceBinding,
      exp,
      previewPath: parsed.data.previewPath,
      previewDeadline: parsed.data.previewDeadline,
    };
  };

  return {
    // A copied address identifies the preview, but carries no proof of access.
    // Recover only the original selector for this account, then check it like a stable link.
    async resumePreview(accountId: string, path: string) {
      const [key] = await database
        .select({ expires: previewKeys.expiresAt, reference: previewKeys.previewReference })
        .from(previewKeys)
        .where(
          and(
            eq(previewKeys.accountId, accountId),
            eq(previewKeys.previewPath, path),
            isNull(previewKeys.revokeRequestedAt),
            gt(previewKeys.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(previewKeys.registeredAt), desc(previewKeys.keyId))
        .limit(1);
      if (!key?.reference) throw new DeviceAccessDenied();
      return { deadline: key.expires.getTime(), reference: key.reference };
    },
    async preview(accountId: string, path: string, deadline: number, reference: string) {
      if (deadline <= Date.now()) throw new DeviceAccessDenied();
      const active = await database
        .select({ id: devices.id, digest: devices.digest })
        .from(devices)
        .where(and(eq(devices.accountId, accountId), isNull(devices.removedAt)));
      const device = active.find(
        ({ digest }) => previewReference(enrollment(bind(digest)), path, deadline) === reference,
      );
      if (!device) throw new DeviceAccessDenied();
      const iat = Math.floor(Date.now() / 1000);
      const { token } = await sign({
        sub: accountId,
        deviceId: device.id,
        deviceBinding: bind(device.digest),
        tokenType: viewerType,
        previewDeadline: deadline,
        previewPath: path,
        iss: issuer,
        aud: audience,
        iat,
        exp: iat + 60,
      });
      return { url: audience + path, token };
    },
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
    previewKeys: previewKeyService(database, previewServiceToken, async (grant, key) => {
      const { sub, deviceId, deviceBinding, exp, previewPath, previewDeadline } = await verify(grant);
      if (!previewPath || !previewDeadline || key.expiresAt.getTime() > previewDeadline) throw new DeviceAccessDenied();
      // Serialize registration with device removal, account disable and snapshot restore.
      await withAccountTransaction(database, sub, async (transaction) => {
        if ((await readBinding(sub, deviceId, transaction)) !== deviceBinding || exp * 1000 <= Date.now())
          throw new DeviceAccessDenied();
        await transaction.insert(previewKeys).values({
          ...key,
          accountId: sub,
          deviceId,
          previewPath,
          previewReference: previewReference(enrollment(deviceBinding), previewPath, key.expiresAt.getTime()),
        });
      });
    }),
    async check(token: string, allowPreview = false) {
      const { sub, deviceId, deviceBinding, exp, previewPath, previewDeadline } = await verify(token);
      if (previewPath && !allowPreview) throw new DeviceAccessDenied();
      const current = await readBinding(sub, deviceId);
      if (!current || !timingSafeEqual(Buffer.from(current, "hex"), Buffer.from(deviceBinding, "hex")))
        throw new DeviceAccessDenied();
      return {
        accountId: sub,
        deviceId,
        enrollment: enrollment(current),
        previewPath,
        previewDeadline,
        expiresAt: new Date(exp * 1000).toISOString(),
      };
    },
  };
}
