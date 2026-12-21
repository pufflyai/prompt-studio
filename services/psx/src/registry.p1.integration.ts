import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import {
  createRegistryClient,
  packExtension,
  packExtensionReleaseBundle,
  packExtensionSource,
} from "pst-extensions/distribution";
import { connectPsx, migratePsx } from "./database";
import { createPackageObjects } from "./objects";
import { provisionPublisher } from "./publishers";
import { objectKey } from "./releases";
import { extensionReleases } from "./schema";
import { createPsx } from "./service";

const root = await mkdtemp(join(tmpdir(), "psx-integration-"));
const connection = connectPsx(process.env.SYNC_TEST_DATABASE_URL!);
const objects = await createPackageObjects(
  {
    endpoint: process.env.SYNC_TEST_OBJECT_ENDPOINT!,
    region: "us-east-1",
    bucket: "psx-packages",
    accessKeyId: "conformance-access",
    secretAccessKey: "conformance-secret-only",
  },
  true,
);
const app = createPsx({ database: connection.db, objects });
const request = (path: string, init?: RequestInit) => app(new Request(`http://psx.test${path}`, init));
const publish = (bytes: Uint8Array, authorised = true, token = "integration-publisher") =>
  request("/api/-/publish", {
    method: "POST",
    headers: authorised ? { authorization: `Bearer ${token}` } : {},
    body: bytes as BodyInit,
  });
const pack = async (content: string, version = "0.45.1", publisher = "pstdio", name = "notes") => {
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name,
      publisher,
      version,
      main: "extension.ts",
      engines: { pstdio: "^0.2.0" },
    }),
  );
  await writeFile(join(root, "extension.ts"), content);
  return packExtension(root);
};
beforeAll(async () => {
  await migratePsx(process.env.SYNC_TEST_DATABASE_URL!, join(import.meta.dir, "../drizzle"));
  await provisionPublisher(
    connection.db,
    "pstdio",
    { issuer: "https://accounts.fixture.test", subject: "publisher" },
    "integration-publisher",
  );
  await provisionPublisher(
    connection.db,
    "alice",
    { issuer: "https://accounts.fixture.test", subject: "alice" },
    "alice-publisher",
  );
});
afterAll(async () => {
  await connection.close();
  objects.close();
  await rm(root, { recursive: true, force: true });
});

test("publishes immutable packages, permits identical retries, persists downloads and withdraws versions", async () => {
  const packed = await pack("export default {};");
  expect((await publish(packed.bytes, false)).status).toBe(401);
  expect((await publish(packed.bytes)).status).toBe(201);
  expect((await publish(packed.bytes)).status).toBe(200);
  const releases = await (await request("/api/pstdio/notes/versions")).json();
  expect(releases.versions).toMatchObject([
    { id: "pstdio.notes", version: "0.45.1", sha256: packed.sha256, withdrawn: false },
  ]);
  const download = await request("/api/pstdio/notes/0.45.1/file");
  expect(new Uint8Array(await download.arrayBuffer())).toEqual(packed.bytes);
  expect((await publish((await pack("export default {changed: true};")).bytes)).status).toBe(409);
  expect((await request("/api/pstdio/notes/0.45.1/withdraw", { method: "POST" })).status).toBe(401);
  expect(
    (
      await request("/api/pstdio/notes/0.45.1/withdraw", {
        method: "POST",
        headers: { authorization: "Bearer integration-publisher" },
      })
    ).status,
  ).toBe(200);
  expect((await (await request("/api/pstdio/notes/versions")).json()).versions[0].withdrawn).toBe(true);
  expect((await publish(packed.bytes)).status).toBe(200);
  expect((await (await request("/api/pstdio/notes/versions")).json()).versions[0].withdrawn).toBe(true);
  expect((await publish((await pack("export default {};", "0.45.2", "alice")).bytes)).status).toBe(403);
});

test("concurrent publishers leave one complete immutable release", async () => {
  const first = await pack("export default {winner: 1};", "0.45.3");
  const second = await pack("export default {winner: 2};", "0.45.3");
  const results = await Promise.all([publish(first.bytes), publish(second.bytes)]);
  expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  const { versions } = await (await request("/api/pstdio/notes/versions")).json();
  const release = versions.find((version: { version: string }) => version.version === "0.45.3");
  const winner = release.sha256 === first.sha256 ? first : second;
  expect(release.sha256).toBe(winner.sha256);
  const downloaded = await request("/api/pstdio/notes/0.45.3/file");
  expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(winner.bytes);
});

test("independent publishers use the same release, discovery and withdrawal contracts", async () => {
  const packed = await pack("export default {};", "1.0.0", "alice");
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(201);
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(200);
  expect(new Uint8Array(await (await request("/api/alice/notes/1.0.0/file")).arrayBuffer())).toEqual(packed.bytes);
  expect(
    (
      await request("/api/pstdio/notes/0.45.1/withdraw", {
        method: "POST",
        headers: { authorization: "Bearer alice-publisher" },
      })
    ).status,
  ).toBe(403);
  const first = await (await request("/api/catalog?limit=1")).json();
  expect(first.items).toMatchObject([{ id: "alice.notes" }]);
  expect(first.nextCursor).toBe("alice.notes");
  const second = await (await request(`/api/catalog?limit=1&cursor=${first.nextCursor}`)).json();
  expect(second.items).toMatchObject([{ id: "pstdio.notes" }]);
  expect(second.nextCursor).toBeNull();
  expect(await (await request("/api/catalog/metrics")).text()).toContain("pstdio_psx_available_extensions 2\n");
  expect((await request("/api/catalog?limit=10000")).status).toBe(400);
  expect(
    (
      await request("/api/alice/notes/1.0.0/withdraw", {
        method: "POST",
        headers: { authorization: "Bearer alice-publisher" },
      })
    ).status,
  ).toBe(200);
});

test("publishes immutable prereleases for exact nightly installation without stable discovery", async () => {
  const packed = await pack("export default {};", "1.0.0-nightly.20261209", "alice");
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(201);
  expect((await request("/api/alice/notes/1.0.0-nightly.20261209/file")).status).toBe(200);
  const catalog = await (await request("/api/catalog")).json();
  expect(catalog.items.some((item: { id: string }) => item.id === "alice.notes")).toBe(false);
  expect(await (await request("/api/catalog/metrics")).text()).toContain("pstdio_psx_available_extensions 1\n");
});

test.each([
  "0.46.0+build.42",
])("refuses ambiguous build-metadata package %s without changing released versions", async (version) => {
  const before = await (await request("/api/pstdio/notes/versions")).json();
  const packed = await pack("export default {};", version);
  const response = await publish(packed.bytes);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Invalid registry version" });
  expect(await (await request("/api/pstdio/notes/versions")).json()).toEqual(before);
});

test("publishes a runtime variant only for the exact immutable source release", async () => {
  const packed = await pack("export default {};", "0.45.4");
  expect((await publish(packed.bytes)).status).toBe(201);
  const makeBundle = (sourceSha256: string, content: string) =>
    packExtensionReleaseBundle(
      { extensionId: "pstdio.notes", version: "0.45.4", sourceSha256, webviews: [] },
      { "runtime.mjs": new TextEncoder().encode(content) },
    );
  const bundle = await makeBundle(packed.sha256, "export default {};");
  const endpoint = "/api/pstdio/notes/0.45.4/bundles";
  const upload = (bytes: Uint8Array, authorized = true) =>
    request(endpoint, {
      method: "POST",
      headers: authorized ? { authorization: "Bearer integration-publisher" } : {},
      body: bytes as BodyInit,
    });
  expect((await upload(bundle.bytes, false)).status).toBe(401);
  expect((await upload((await makeBundle("a".repeat(64), "export default {};")).bytes)).status).toBe(400);
  expect((await upload(bundle.bytes)).status).toBe(201);
  expect((await upload(bundle.bytes)).status).toBe(200);
  expect((await upload((await makeBundle(packed.sha256, "export default {edited: true};")).bytes)).status).toBe(409);
  const { versions } = await (await request("/api/pstdio/notes/versions")).json();
  expect(versions).toContainEqual(expect.objectContaining({ version: "0.45.4", bundles: [bundle.descriptor] }));
  const served = await request(`${endpoint}/${bundle.descriptor.sha256}`);
  expect(served.status).toBe(200);
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(bundle.bytes);
});

test("serves a release-bound public preview without opening the package archive", async () => {
  const version = "0.45.5";
  const packed = await pack("throw new Error('an extension must never run during browse');", version);
  expect((await publish(packed.bytes)).status).toBe(201);
  const endpoint = `/api/pstdio/notes/${version}/preview`;
  const preview = {
    schemaVersion: 1,
    extensionId: "pstdio.notes",
    version,
    sourceSha256: packed.sha256,
    contributions: {
      groups: [{ key: "commands", rows: [{ id: "pstdio.notes.command.read", title: "Read note" }] }],
      shortcuts: [],
    },
  };
  const upload = (body: unknown, authorised = true) =>
    request(endpoint, {
      method: "POST",
      headers: authorised ? { authorization: "Bearer integration-publisher" } : {},
      body: JSON.stringify(body),
    });
  const listing = async () => (await (await request("/api/pstdio/notes/versions")).json()).versions;
  expect(await listing()).toContainEqual(expect.objectContaining({ version }));
  expect((await listing()).find((release: { version: string }) => release.version === version).preview).toBeUndefined();
  expect((await upload(preview, false)).status).toBe(401);
  expect((await upload({ ...preview, sourceSha256: "a".repeat(64) })).status).toBe(400);
  const accepted = await upload({ ...preview, sourcePath: "/private/source.ts" });
  expect(accepted.status).toBe(201);
  const descriptor = await accepted.json();
  expect((await upload(preview)).status).toBe(200);
  expect((await upload({ ...preview, contributions: { groups: [], shortcuts: [] } })).status).toBe(409);
  expect(await listing()).toContainEqual(expect.objectContaining({ version, preview: descriptor }));
  const served = await request(`${endpoint}/${descriptor.sha256}`);
  expect(served.headers.get("content-type")).toBe("application/json");
  expect(await served.json()).toEqual(preview);
});

test("a valid long package name cannot hide other publishers from discovery", async () => {
  const name = "x".repeat(201);
  expect(
    (await publish((await pack("export default {};", "1.0.0", "alice", name)).bytes, true, "alice-publisher")).status,
  ).toBe(201);
  const server = Bun.serve({ port: 0, fetch: app });
  try {
    const page = await createRegistryClient(server.url.origin).catalog();
    expect(page.items.find((item) => item.id === `alice.${name}`)?.displayName.length).toBe(200);
    expect(page.items.some((item) => item.id === "pstdio.notes")).toBe(true);
  } finally {
    await server.stop();
  }
});

test("the owner can recover legacy pack discovery metadata with an identical public publication", async () => {
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      publisher: "alice",
      name: "writing",
      version: "1.0.0",
      displayName: "Writing tools",
      main: "extension.ts",
      engines: { pstdio: "^0.6.6" },
      extensionPack: ["pstdio.notes"],
    }),
  );
  await writeFile(join(root, "extension.ts"), "export default {};");
  const packed = await packExtension(root);
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(201);
  // An older registry stored the same immutable bytes before these derived fields existed.
  await connection.db
    .update(extensionReleases)
    .set({ displayName: null, extensionPack: null })
    .where(eq(extensionReleases.extensionId, "alice.writing"));
  expect((await publish(packed.bytes)).status).toBe(403);
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(200);
  const releases = await (await request("/api/alice/writing/versions")).json();
  expect(releases.versions[0]).toMatchObject({
    sha256: packed.sha256,
    displayName: "Writing tools",
    extensionPack: ["pstdio.notes"],
  });
  expect((await (await request("/api/catalog?limit=100")).json()).items).toContainEqual(
    expect.objectContaining({ id: "alice.writing", extensionPack: ["pstdio.notes"] }),
  );
});

test("pack discovery matches semantic version order and the requesting host API", async () => {
  for (const [version, api, member] of [
    ["3.0.0", "^0.7.0", "alice.future"],
    ["2.0.0", "^0.6.6", "alice.current"],
    ["1.5.0", "^0.6.6", "alice.historical"],
  ]) {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        publisher: "alice",
        name: "writing",
        version,
        displayName: `Writing ${version}`,
        main: "extension.ts",
        engines: { pstdio: api },
        extensionPack: [member],
      }),
    );
    await writeFile(join(root, "extension.ts"), "export default {};");
    expect((await publish((await packExtension(root)).bytes, true, "alice-publisher")).status).toBe(201);
  }
  const compatible = await (await request("/api/catalog?apiVersion=0.6.6")).json();
  expect(compatible.items).toContainEqual(
    expect.objectContaining({
      id: "alice.writing",
      displayName: "Writing 2.0.0",
      version: "2.0.0",
      extensionPack: ["alice.current"],
    }),
  );
  const latest = await (await request("/api/catalog")).json();
  expect(latest.items).toContainEqual(
    expect.objectContaining({
      id: "alice.writing",
      displayName: "Writing 3.0.0",
      version: "3.0.0",
      extensionPack: ["alice.future"],
    }),
  );
});

test("independent publishers retain their packaged SVG icons in public discovery", async () => {
  await pack("export default {};", "1.0.0", "alice", "icon-tool");
  const path = join(root, "package.json");
  await writeFile(path, JSON.stringify({ ...(await Bun.file(path).json()), icon: "./icon.svg" }));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h8v8z"/></svg>';
  await writeFile(join(root, "icon.svg"), svg);
  const packed = await packExtension(root);
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(201);
  const page = await (await request("/api/catalog?limit=100")).json();
  const row = page.items.find((item: { id: string }) => item.id === "alice.icon-tool");
  expect(row.icon).toBe("./api/alice/icon-tool/1.0.0/icon");
  const icon = await request(row.icon.slice(1));
  expect(icon.headers.get("content-type")).toBe("image/svg+xml");
  expect(icon.headers.get("cache-control")).toContain("immutable");
  expect(await icon.text()).toBe(svg);
  expect((await publish(packed.bytes, true, "alice-publisher")).status).toBe(200);
  expect(await (await request(row.icon.slice(1))).text()).toBe(svg);
});

test("the optional GitHub extension appears in the public catalog after publication", async () => {
  const packed = await pack("export default {};", "0.2.0", "pstdio", "github");
  expect((await publish(packed.bytes)).status).toBe(201);
  const page = await (await request("/api/catalog?apiVersion=0.2.0")).json();
  expect(page.items).toContainEqual(expect.objectContaining({ id: "pstdio.github", version: "0.2.0" }));
});

test("only identical retries can restore catalog metadata for a short-only 0.6.7 release", async () => {
  const raw = {
    publisher: "alice",
    name: "short-only",
    version: "1.0.0",
    main: "extension.ts",
    engines: { pst: "^0.6.7" },
    displayName: "Writing tools",
    extensionPack: ["pstdio.notes"],
  };
  await writeFile(join(root, "package.json"), JSON.stringify(raw));
  await writeFile(join(root, "extension.ts"), "export default {}");
  const source = await packExtensionSource(root);
  const upload = (bytes: Uint8Array) => publish(bytes, true, "alice-publisher");
  expect((await upload(source.bytes)).status).toBe(400);

  // Seed the immutable source as stored before PSX enforced the publication minimum.
  const release = {
    extensionId: source.manifest.id,
    version: raw.version,
    enginesPstdio: raw.engines.pst,
    sha256: source.sha256,
  };
  await objects.put(objectKey(release), source.bytes);
  await connection.db.insert(extensionReleases).values(release);
  expect((await publish(source.bytes)).status).toBe(403);
  await writeFile(join(root, "extension.ts"), "export default { changed: true }");
  expect((await upload((await packExtensionSource(root)).bytes)).status).toBe(409);
  expect((await upload(source.bytes)).status).toBe(200);
  const versions = await (await request("/api/alice/short-only/versions")).json();
  expect(versions.versions).toMatchObject([
    {
      sha256: source.sha256,
      displayName: raw.displayName,
      extensionPack: raw.extensionPack,
      enginesPstdio: raw.engines.pst,
    },
  ]);
});
