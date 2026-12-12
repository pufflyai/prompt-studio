import { createHmac, timingSafeEqual } from "node:crypto";
import { type NativeOperations, nativeAuthorityId, nativeBindingKey, nativeHash } from "pstdio-records";
import { nativeIssuerEnvelopeSchema, nativeIssuerRefSchema } from "./issuer-schema";
import type { NativeIssuerRef, NativeIssuerScope, NativeSignedValue } from "./types";
import { NativeIssuerUnavailable } from "./types";

const mac = (key: Uint8Array, value: string) => createHmac("sha256", key).update(value).digest("hex");
const equal = (first: string, second: string) => {
  const a = Buffer.from(first, "hex");
  const b = Buffer.from(second, "hex");
  return a.length === 32 && b.length === 32 && timingSafeEqual(a, b);
};
const challenge = (ref: Omit<NativeIssuerRef, "keyCheck">) =>
  JSON.stringify([
    "records-native-issuer/v1",
    ref.homeId,
    ref.localAuthorityId,
    ref.scopeId,
    ref.issuerId,
    ref.keyId,
    ref.secretRef,
  ]);

export const nativeIssuerIdentity = (homeId: string, scope: NativeIssuerScope) => {
  const localAuthorityId = nativeAuthorityId(homeId, scope.field.spaceKey, scope.replicaId);
  return { localAuthorityId, scopeId: nativeHash(JSON.stringify([localAuthorityId, nativeBindingKey(scope.field)])) };
};
export const createNativeIssuerRef = (homeId: string, scope: NativeIssuerScope, secretRef: string, key: Uint8Array) => {
  const ref = {
    format: 1 as const,
    homeId,
    ...nativeIssuerIdentity(homeId, scope),
    issuerId: crypto.randomUUID(),
    keyId: crypto.randomUUID(),
    secretRef,
  };
  return nativeIssuerRefSchema.parse({ ...ref, keyCheck: mac(key, challenge(ref)) });
};
export const encodeNativeIssuer = (ref: NativeIssuerRef, key: Uint8Array) =>
  JSON.stringify({ format: 1, ref: nativeIssuerRefSchema.parse(ref), key: Buffer.from(key).toString("base64") });

export const readNativeIssuerKey = (ref: NativeIssuerRef, encoded: string | null) => {
  if (encoded === null) throw new NativeIssuerUnavailable("missing");
  let key: Buffer | undefined;
  try {
    const value = nativeIssuerEnvelopeSchema.parse(JSON.parse(encoded));
    if (JSON.stringify(value.ref) !== JSON.stringify(nativeIssuerRefSchema.parse(ref)))
      throw new Error("Wrong issuer ref");
    key = Buffer.from(value.key, "base64");
    if (key.length !== 32 || !equal(ref.keyCheck, mac(key, challenge(ref)))) throw new Error("Wrong issuer key");
    return key;
  } catch (error) {
    key?.fill(0);
    throw new NativeIssuerUnavailable("damaged", error);
  }
};

export const nativeSigner = (ref: NativeIssuerRef, key: Buffer, operation: ReturnType<NativeOperations["begin"]>) => {
  operation.ready(() => key.fill(0));
  return Object.freeze({
    ref: Object.freeze(structuredClone(ref)),
    assertActive: operation.assertActive,
    sign<T>(value: T) {
      operation.assertActive();
      const body = JSON.stringify(value);
      if (body === undefined) throw new Error("Native signed value must be JSON");
      const signed: NativeSignedValue<T> = { body, mac: mac(key, body) };
      return signed;
    },
    verify<T>(signed: NativeSignedValue<T>) {
      operation.assertActive();
      if (!/^[a-f0-9]{64}$/.test(signed.mac) || !equal(signed.mac, mac(key, signed.body)))
        throw new NativeIssuerUnavailable("damaged");
      return JSON.parse(signed.body) as T;
    },
    release: operation.release,
  });
};
