import { and, eq, isNull, like } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { PsxDatabase } from "./database";
import { extensionReleases, publisherCredentials, publishers } from "./schema";

export const publisherAudience = "pstdio-extension-publishing";
export const publisherNamespace = /^[a-z][a-z0-9-]*$/;
export const credentialDigest = (secret: string) => new Bun.CryptoHasher("sha256").update(secret).digest("hex");
export const bearer = (request: Request) =>
  /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get("authorization") ?? "")?.[1];
export class PublisherRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
const denied = () => new PublisherRequestError("Publisher authentication required", 401);
export const createPublisherIdentityVerifier = (issuer: string) => {
  const url = new URL(issuer);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid publisher account issuer");
  const origin = issuer.replace(/\/$/, "");
  const keys = createRemoteJWKSet(new URL(`${origin}/api/auth/jwks`));
  return async (token: string | undefined) => {
    if (!token) throw denied();
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: origin,
        audience: publisherAudience,
        algorithms: ["EdDSA"],
        requiredClaims: ["sub", "iat", "exp"],
      });
      if (
        payload.tokenType !== "pstdio-publisher-identity" ||
        !payload.sub ||
        payload.sub.length > 512 ||
        !Number.isInteger(payload.iat) ||
        !Number.isInteger(payload.exp) ||
        payload.exp! - payload.iat! > 300 ||
        payload.exp! <= payload.iat! ||
        payload.iat! > Date.now() / 1000
      )
        throw denied();
      return { issuer: origin, subject: payload.sub };
    } catch {
      throw denied();
    }
  };
};
export const readPublisherCredential = async (database: PsxDatabase, request: Request) => {
  const secret = bearer(request);
  if (!secret) throw denied();
  const [credential] = await database
    .select()
    .from(publisherCredentials)
    .where(and(eq(publisherCredentials.digest, credentialDigest(secret)), isNull(publisherCredentials.revokedAt)))
    .limit(1);
  if (!credential) throw denied();
  return credential.namespace;
};
export const requirePublisher = (actual: string, namespace: string) => {
  if (actual !== namespace) throw new PublisherRequestError("Credential does not own this publisher namespace", 403);
};

/** Operator recovery/migration uses the same ownership rows and scoped credentials as public registration. */
export const provisionPublisher = async (
  database: PsxDatabase,
  namespace: string,
  owner: { issuer: string; subject: string },
  token?: string,
) => {
  if (!publisherNamespace.test(namespace) || !owner.issuer || !owner.subject)
    throw new Error("Invalid publisher owner");
  await database
    .insert(publishers)
    .values({ namespace, ownerIssuer: owner.issuer, ownerSubject: owner.subject })
    .onConflictDoNothing();
  const [saved] = await database.select().from(publishers).where(eq(publishers.namespace, namespace));
  if (saved?.ownerIssuer !== owner.issuer || saved.ownerSubject !== owner.subject)
    throw new Error("Publisher already has a different owner");
  if (token) {
    const digest = credentialDigest(token);
    await database.insert(publisherCredentials).values({ id: digest, namespace, digest }).onConflictDoNothing();
    const [credential] = await database
      .select()
      .from(publisherCredentials)
      .where(eq(publisherCredentials.digest, digest));
    if (credential?.namespace !== namespace) throw new Error("Credential is already assigned to another publisher");
  }
};

export const publisherRequest = async (
  database: PsxDatabase,
  verify: ReturnType<typeof createPublisherIdentityVerifier> | undefined,
  request: Request,
  path: string,
) => {
  const match = /^\/api\/publishers\/([a-z][a-z0-9-]*)(?:\/tokens(?:\/([a-zA-Z0-9-]+))?)?$/.exec(path);
  if (!match) return null;
  if (!verify) throw new PublisherRequestError("Publisher account identity is not configured", 503);
  const owner = await verify(bearer(request));
  const [, namespace, tokenId] = match;
  const [existing] = await database.select().from(publishers).where(eq(publishers.namespace, namespace!));
  const owns = existing?.ownerIssuer === owner.issuer && existing.ownerSubject === owner.subject;
  const headers = { "cache-control": "no-store" };
  if (!path.includes("/tokens") && request.method === "POST") {
    if (existing) return Response.json({ namespace }, { status: owns ? 200 : 409, headers });
    // Historical releases reserve their namespace until an operator verifies its owner.
    const historical = await database
      .select({ id: extensionReleases.extensionId })
      .from(extensionReleases)
      .where(like(extensionReleases.extensionId, `${namespace}.%`))
      .limit(1);
    if (historical.length)
      throw new PublisherRequestError("Existing publisher ownership requires operator recovery", 409);
    const inserted = await database
      .insert(publishers)
      .values({ namespace: namespace!, ownerIssuer: owner.issuer, ownerSubject: owner.subject })
      .onConflictDoNothing()
      .returning();
    if (!inserted.length) throw new PublisherRequestError("Publisher namespace already claimed", 409);
    return Response.json({ namespace }, { status: 201, headers });
  }
  if (!owns) throw new PublisherRequestError("Publisher owner required", 403);
  if (path.endsWith("/tokens") && request.method === "POST") {
    const token = `psx_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`;
    const id = crypto.randomUUID();
    await database.insert(publisherCredentials).values({ id, namespace: namespace!, digest: credentialDigest(token) });
    return Response.json({ id, namespace, token }, { status: 201, headers });
  }
  if (tokenId && request.method === "DELETE") {
    await database
      .update(publisherCredentials)
      .set({ revokedAt: new Date() })
      .where(and(eq(publisherCredentials.namespace, namespace!), eq(publisherCredentials.id, tokenId)));
    return Response.json({ revoked: true }, { headers });
  }
  return Response.json({ error: "Method not allowed" }, { status: 405 });
};
