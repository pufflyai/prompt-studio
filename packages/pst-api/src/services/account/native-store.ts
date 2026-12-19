import { createHash } from "node:crypto";
import { serviceAddress } from "pstdio-sync/relay";
import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

// The device credential stays in this private native file. Host API responses never include it.
export const deviceLoginSchema = z.strictObject({
  managerOrigin: z.string().transform(serviceAddress),
  relayOrigin: z.string().transform(serviceAddress),
  accountId: identitySchema,
  deviceId: identitySchema,
  token: z.string().min(1),
  email: z.string().optional(),
});
const fileSchema = z.strictObject({
  login: deviceLoginSchema.nullable(),
  deploymentOrigin: z.url().optional(),
  signingKeys: z.strictObject({ publicKey: z.string(), privateKey: z.string() }).optional(),
  rejected: z
    .object({
      deviceId: identitySchema,
      credentialHash: z.string(),
      managerOrigin: z.string().optional(),
      accountId: identitySchema.optional(),
    })
    .optional(),
});
const credentialHash = (token: string) => createHash("sha256").update(token).digest("hex");
export type DeviceLogin = z.infer<typeof deviceLoginSchema>;

export const matchesDeviceLogin = (first: DeviceLogin | null | undefined, second: DeviceLogin) =>
  Boolean(
    first &&
      first.token === second.token &&
      first.deviceId === second.deviceId &&
      first.accountId === second.accountId &&
      first.managerOrigin === second.managerOrigin,
  );

export const createNativeStore = (path: string) => {
  const readStateRaw = async () => readPrivateFile(path, fileSchema, { login: null });
  const readLoginRaw = async () => (await readStateRaw()).login;
  return {
    read: () => serializeNativeWrite(path, readLoginRaw),
    readDeployment: () =>
      serializeNativeWrite(path, async () => {
        const { deploymentOrigin, login } = await readStateRaw();
        return { deploymentOrigin: deploymentOrigin ?? null, login };
      }),
    selectDeployment: (
      expected: { deploymentOrigin: string | null; login: DeviceLogin | null },
      next: string | null,
      switching: boolean,
    ) =>
      serializeNativeWrite(path, async () => {
        const state = await readStateRaw();
        const sameLogin = expected.login ? matchesDeviceLogin(state.login, expected.login) : state.login === null;
        if (!sameLogin || (state.deploymentOrigin ?? null) !== expected.deploymentOrigin) return false;
        const preserved = switching ? { login: null } : state;
        await writePrivateFile(path, { ...preserved, deploymentOrigin: next ?? undefined });
        return true;
      }),
    signingKeys: (token: string) =>
      serializeNativeWrite(path, async () => {
        const state = await readStateRaw();
        if (state.login?.token !== token) throw new Error("Device login changed");
        if (state.signingKeys) return state.signingKeys;
        const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
        const signingKeys = {
          publicKey: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"),
          privateKey: Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64url"),
        };
        await writePrivateFile(path, { ...state, signingKeys });
        return signingKeys;
      }),
    signInRequired: (deviceId: string) =>
      serializeNativeWrite(path, async () => (await readStateRaw()).rejected?.deviceId === deviceId),
    save: (login: z.input<typeof deviceLoginSchema>) =>
      serializeNativeWrite(path, async () => {
        const { deploymentOrigin } = await readStateRaw();
        await writePrivateFile(path, { login: deviceLoginSchema.parse(login), deploymentOrigin });
      }),
    // Clears the login only while it still holds this credential, so a newer login is kept.
    forget: (token: string | null, expected?: DeviceLogin) =>
      serializeNativeWrite(path, async () => {
        const state = await readStateRaw();
        const sameLogin =
          (state.login?.token ?? null) === token && (!expected || matchesDeviceLogin(state.login, expected));
        const sameRejection =
          token !== null &&
          state.rejected?.credentialHash === credentialHash(token) &&
          (!expected ||
            (state.rejected?.managerOrigin === expected.managerOrigin &&
              state.rejected.accountId === expected.accountId &&
              state.rejected.deviceId === expected.deviceId));
        if (sameLogin || sameRejection)
          await writePrivateFile(path, { login: null, deploymentOrigin: state.deploymentOrigin });
      }),
    reject: (token: string, expected?: DeviceLogin) =>
      serializeNativeWrite(path, async () => {
        const { login, deploymentOrigin } = await readStateRaw();
        if (login?.token === token && (!expected || matchesDeviceLogin(login, expected)))
          await writePrivateFile(path, {
            login: null,
            deploymentOrigin,
            rejected: {
              deviceId: login.deviceId,
              credentialHash: credentialHash(token),
              managerOrigin: login.managerOrigin,
              accountId: login.accountId,
            },
          });
      }),
  };
};

/** A project scope keeps its owning account separate from the device's signed-in user. */
export type ScopedDeviceLogin = DeviceLogin & { userId?: string };
export const scopeDeviceLogin = (login: DeviceLogin, accountId = login.accountId): ScopedDeviceLogin =>
  accountId === login.accountId ? login : { ...login, userId: login.accountId, accountId };
export const scopedAccountId = (login: ScopedDeviceLogin) => (login.userId ? login.accountId : undefined);
export const signedInIdentity = (login: Pick<ScopedDeviceLogin, "userId" | "accountId" | "managerOrigin">) => ({
  accountId: login.userId ?? login.accountId,
  managerOrigin: login.managerOrigin,
});
