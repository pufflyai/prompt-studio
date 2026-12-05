import { createHash, createPublicKey, type KeyObject, verify } from "node:crypto";
import { z } from "zod";
import { parseExtensionCatalog } from "./extension-catalog-schema";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

const name = z.string().trim().min(1);
const envelopeSchema = z
  .object({ version: z.literal(1), keyId: name, payload: z.string().min(1), signature: z.string().min(1) })
  .strict();
const trustSchema = z
  .object({
    version: z.literal(1),
    catalogs: z.array(
      z
        .object({ url: name, catalogId: name, keys: z.array(z.object({ id: name, publicKeyPem: name }).strict()) })
        .strict(),
    ),
  })
  .strict();
const payloadSchema = z
  .object({
    version: z.literal(2),
    catalogId: name,
    sequence: z.number().int().safe().nonnegative(),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    extensions: z.array(z.unknown()),
  })
  .strict();

export const catalogUrl = (input: string) => {
  const url = URL.canParse(input) ? new URL(input) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password || url.hash)
    throw new Error("Expected an HTTPS catalog URL without credentials or fragment.");
  return url.href;
};

export const catalogTrust = (text: string, url: string) => {
  try {
    const file = trustSchema.parse(JSON.parse(text));
    const catalogs = new Map<string, { id: string; keys: Map<string, KeyObject> }>();
    for (const entry of file.catalogs) {
      const address = catalogUrl(entry.url);
      if (catalogs.has(address)) throw new Error();
      const keys = new Map<string, KeyObject>();
      for (const { id, publicKeyPem } of entry.keys) {
        if (keys.has(id) || !/^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----$/.test(publicKeyPem.trim()))
          throw new Error();
        const key = createPublicKey(publicKeyPem);
        if (key.asymmetricKeyType !== "ed25519") throw new Error();
        keys.set(id, key);
      }
      catalogs.set(address, { id: entry.catalogId, keys });
    }
    const trust = catalogs.get(catalogUrl(url));
    if (trust) return trust;
  } catch {
    // Parser and crypto errors may quote operator input.
  }
  throw new Error("No valid catalog trust configuration for this URL.");
};

const decode = (encoded: string) => {
  if (encoded.length > MAX_RESPONSE_BYTES) throw new Error();
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded) throw new Error();
  return bytes;
};
export const signedCatalogBytes = (payload: Buffer) =>
  Buffer.concat([Buffer.from("pstdio-extension-catalog-v1\n"), payload]);

export const catalogPayload = (bytes: Buffer, now = Date.now()) => {
  try {
    const data = payloadSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const catalog = parseExtensionCatalog({ version: 1, extensions: data.extensions });
    for (const { origin } of catalog.extensions) {
      if (!/^[a-f0-9]{40}$/.test(origin.ref)) throw new Error();
      const url = new URL(origin.url);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error();
      if (
        origin.path.split(/[\\/]/).some((part) => !part || part === "." || part === "..") ||
        /^[a-z]:/i.test(origin.path)
      )
        throw new Error();
    }
    if (!(Date.parse(data.issuedAt) <= now && now < Date.parse(data.expiresAt))) throw new Error();
    return {
      catalog,
      id: data.catalogId,
      sequence: data.sequence,
      digest: createHash("sha256").update(bytes).digest("hex"),
    };
  } catch {
    throw new Error("Invalid or expired signed catalog payload. Check dates, schema and pinned source commits.");
  }
};

const checkEnvelopeSize = (text: string) => {
  if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new Error("Signed catalog exceeds the envelope size limit.");
};

export const serializeSignedCatalog = (keyId: string, payload: Buffer, signature: Buffer) => {
  const envelope = envelopeSchema.parse({
    version: 1,
    keyId,
    payload: payload.toString("base64"),
    signature: signature.toString("base64"),
  });
  const text = JSON.stringify(envelope);
  checkEnvelopeSize(text);
  return text;
};

export const verifySignedCatalog = (text: string, trust: ReturnType<typeof catalogTrust>) => {
  try {
    checkEnvelopeSize(text);
    const env = envelopeSchema.parse(JSON.parse(text));
    const key = trust.keys.get(env.keyId);
    const bytes = decode(env.payload);
    if (!key || !verify(null, signedCatalogBytes(bytes), key, decode(env.signature))) throw new Error();
    const payload = catalogPayload(bytes);
    if (trust.id !== payload.id) throw new Error();
    return payload;
  } catch {
    throw new Error("Catalog verification failed. Check its signature, identity, validity period and trusted keys.");
  }
};
