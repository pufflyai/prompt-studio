import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { connectPsx, migratePsx } from "./database";
import { createPackageObjects } from "./objects";
import { createPsx } from "./service";

const connection = connectPsx(process.env.SYNC_TEST_DATABASE_URL!);
const objects = await createPackageObjects(
  {
    endpoint: process.env.SYNC_TEST_OBJECT_ENDPOINT!,
    region: "us-east-1",
    bucket: "publisher-tests",
    accessKeyId: "conformance-access",
    secretAccessKey: "conformance-secret-only",
  },
  true,
);
const keys = await generateKeyPair("EdDSA");
const jwk = { ...(await exportJWK(keys.publicKey)), kid: "publisher-test", alg: "EdDSA" };
const issuer = Bun.serve({ port: 0, fetch: () => Response.json({ keys: [jwk] }) });
const app = createPsx({ database: connection.db, objects, accountIssuer: issuer.url.origin });
const identity = (subject: string, audience = "pstdio-extension-publishing") =>
  new SignJWT({ tokenType: "pstdio-publisher-identity" })
    .setSubject(subject)
    .setIssuer(issuer.url.origin)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .setProtectedHeader({ alg: "EdDSA", kid: "publisher-test" })
    .sign(keys.privateKey);
const request = (path: string, token: string, method = "POST") =>
  app(new Request(`http://psx.test${path}`, { method, headers: { authorization: `Bearer ${token}` } }));
beforeAll(() => migratePsx(process.env.SYNC_TEST_DATABASE_URL!, join(import.meta.dir, "../drizzle")));
afterAll(async () => {
  await connection.close();
  objects.close();
  await issuer.stop();
});

test("each publisher owns its namespace and revocable publication credentials", async () => {
  const alice = await identity("alice-account");
  const bob = await identity("bob-account");
  expect((await request("/api/publishers/alice", alice)).status).toBe(201);
  expect((await request("/api/publishers/alice", alice)).status).toBe(200);
  expect((await request("/api/publishers/alice", bob)).status).toBe(409);
  expect((await request("/api/publishers/alice/tokens", bob)).status).toBe(403);
  const issued = await request("/api/publishers/alice/tokens", alice);
  expect(issued.status).toBe(201);
  const credential = await issued.json();
  expect(credential.token).toStartWith("psx_");
  expect((await request(`/api/publishers/alice/tokens/${credential.id}`, alice, "DELETE")).status).toBe(200);
  expect((await request("/api/-/publish", credential.token)).status).toBe(401);
  expect((await request("/api/publishers/bad-audience", await identity("alice-account", "relay"))).status).toBe(401);
});

test("namespace claims are atomic and pstdio has no registration exception", async () => {
  const tokens = await Promise.all([identity("owner-one"), identity("owner-two")]);
  const results = await Promise.all(tokens.map((token) => request("/api/publishers/race", token)));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect((await request("/api/publishers/pstdio", tokens[0]!)).status).toBe(201);
  expect((await request("/api/publishers/pstdio/tokens", tokens[1]!)).status).toBe(403);
});

test("publisher names matching operation words still use ordinary namespace routes", async () => {
  const owner = await identity("token-names-owner");
  for (const namespace of ["tokens", "tokens-team"]) {
    expect((await request(`/api/publishers/${namespace}`, owner)).status).toBe(201);
    expect((await request(`/api/publishers/${namespace}/tokens`, owner)).status).toBe(201);
  }
});
