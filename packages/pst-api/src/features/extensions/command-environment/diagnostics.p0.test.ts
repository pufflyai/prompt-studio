import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  createInvocationScope,
  prepareExtensionRevision,
  stopExtensionPreparation,
} from "pstdio-extensions";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { createDiagnosticsApi, isVerifiedSource } from "./diagnostics";

const logger = { info: () => {}, warn: () => {}, error: () => {} };
const registryOrigin = "https://registry.example.test";
let root: string;
let checkout: { sourcePath: string; revisionId: string };
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "diagnostic-permission-"));
  const sourcePath = join(root, "performance");
  await mkdir(sourcePath);
  await writeFile(
    join(sourcePath, "package.json"),
    JSON.stringify({
      name: "performance",
      publisher: "pstdio",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  await writeFile(join(sourcePath, "extension.ts"), "export default {};");
  const revision = await prepareExtensionRevision(sourcePath, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(sourcePath, {
    ...revision,
    verifiedInstall: {
      sourcePath,
      ref: `psx:${JSON.stringify({ registry: registryOrigin, id: "pstdio.performance", version: "1.0.0" })}`,
    },
  });
  checkout = { sourcePath, revisionId: revision.id };
});
afterAll(async () => {
  await stopExtensionPreparation();
  await rm(root, { recursive: true, force: true });
});
const monitor = () =>
  createDiagnosticsApi({ extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin });

test("a mismatched extension identity may not profile another revision", async () => {
  for (const extensionId of ["example.tool", "pstdio.not-in-catalog"]) {
    await expectRejection(
      createDiagnosticsApi({ extensionId, source: checkout, releaseRegistry: registryOrigin }).capture({
        kind: "cpu",
        durationMs: 10,
      }),
    ).toMatchObject({ code: "diagnostics_forbidden" });
  }
});

test("a registered catalog id with no verified install may not profile the host", async () => {
  const folder = { sourcePath: import.meta.dirname };
  await expectRejection(
    createDiagnosticsApi({ extensionId: "pstdio.performance", source: folder }).capture({
      kind: "cpu",
      durationMs: 10,
    }),
  ).toMatchObject({ code: "diagnostics_forbidden" });
  expect(await isVerifiedSource("pstdio.performance", folder)).toBe(false);
});

test("an adopted extension from the configured registry can profile", async () => {
  expect(await isVerifiedSource("pstdio.performance", checkout, registryOrigin)).toBe(true);
});

test("a verified installed extension profiles the host process", async () => {
  const result = await monitor().capture({ kind: "cpu", durationMs: 20 });
  expect(result.data.pid).toBe(process.pid);
  expect(result.data.profile?.nodes.length).toBeGreaterThan(0);
});

test("cancelling the invocation stops its capture and frees the profiler", async () => {
  const host = new AbortController();
  const scope = createInvocationScope({ logger, parent: host.signal });
  const capture = createDiagnosticsApi(
    { extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin },
    scope,
  ).capture({
    kind: "cpu",
    durationMs: 60_000,
  });
  await Bun.sleep(20);
  const started = performance.now();
  host.abort();
  await expectRejection(capture).toBeDefined();
  expect(performance.now() - started).toBeLessThan(1000);
  const next = await monitor().capture({ kind: "cpu", durationMs: 10 });
  expect(next.data.profile?.nodes.length).toBeGreaterThan(0);
});

test("a capture ends with the invocation that started it", async () => {
  const scope = createInvocationScope({ logger });
  const capture = createDiagnosticsApi(
    { extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin },
    scope,
  ).capture({
    kind: "coverage",
    durationMs: 60_000,
  });
  await Bun.sleep(20);
  await scope.close();
  await expectRejection(capture).toThrow("The invocation that started the capture ended.");
});

test("malformed capture requests return a diagnostic error before registering cleanup", async () => {
  const scope = createInvocationScope({ logger });
  let registrations = 0;
  const diagnostics = createDiagnosticsApi(
    { extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin },
    {
      ...scope,
      register(cleanup) {
        registrations++;
        scope.register(cleanup);
      },
    },
  );
  for (const request of [null, { kind: "cpu", durationMs: 20, signal: {} }, { kind: "cpu", durationMs: 0 }]) {
    await expectRejection(diagnostics.capture(request as never)).toMatchObject({ code: "diagnostics_invalid_input" });
  }
  expect(registrations).toBe(0);
});

test("closing an invocation releases profiler admission before the next capture", async () => {
  const scope = createInvocationScope({ logger });
  const capture = createDiagnosticsApi(
    { extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin },
    scope,
  ).capture({
    kind: "cpu",
    durationMs: 60_000,
  });
  const ended = expectRejection(capture).toThrow("The invocation that started the capture ended.");
  await Bun.sleep(20);
  await scope.close();
  expect((await monitor().capture({ kind: "cpu", durationMs: 10 })).data.profile?.nodes.length).toBeGreaterThan(0);
  await ended;
});

test("a scope owns one cleanup for repeated valid captures", async () => {
  const scope = createInvocationScope({ logger });
  let registrations = 0;
  const diagnostics = createDiagnosticsApi(
    { extensionId: "pstdio.performance", source: checkout, releaseRegistry: registryOrigin },
    {
      ...scope,
      register(cleanup) {
        registrations++;
        scope.register(cleanup);
      },
    },
  );
  try {
    for (let i = 0; i < 3; i++) await diagnostics.capture({ kind: "cpu", durationMs: 10 });
    expect(registrations).toBe(1);
  } finally {
    await scope.close();
  }
});

test("an independent publisher has the same registry and adopted revision checks", async () => {
  const root = await mkdtemp(join(tmpdir(), "diagnostics-registry-origin-"));
  const previousHome = process.env.PSTDIO_HOME;
  const sourcePath = join(root, "performance");
  process.env.PSTDIO_HOME = join(root, "home");
  try {
    await mkdir(sourcePath);
    await writeFile(
      join(sourcePath, "package.json"),
      JSON.stringify({
        name: "performance",
        publisher: "alice",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      }),
    );
    await writeFile(join(sourcePath, "extension.ts"), "export default {};");
    const registry = "https://registry.example.test";
    const revision = await prepareExtensionRevision(sourcePath, { extensionApiMode: legacyExtensionApi });
    const source = { sourcePath, revisionId: revision.id };
    expect(await isVerifiedSource("alice.performance", source, registry)).toBe(false);
    await acceptPreparedRevision(sourcePath, {
      ...revision,
      verifiedInstall: {
        sourcePath,
        ref: `psx:${JSON.stringify({ registry, id: "alice.performance", version: "1.0.0" })}`,
      },
    });
    expect(await isVerifiedSource("alice.performance", source, `${registry}/`)).toBe(true);
    expect(await isVerifiedSource("alice.performance", source, "https://other.example.test")).toBe(false);
    expect(await isVerifiedSource("alice.performance", source)).toBe(false);
    await writeFile(join(sourcePath, "extension.ts"), "export default { commands: [] };");
    const replacement = await prepareExtensionRevision(sourcePath, { extensionApiMode: legacyExtensionApi });
    await acceptPreparedRevision(sourcePath, replacement);
    expect(await isVerifiedSource("alice.performance", source, registry)).toBe(false);
    expect(await isVerifiedSource("alice.performance", { sourcePath, revisionId: replacement.id }, registry)).toBe(
      false,
    );
  } finally {
    await stopExtensionPreparation();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
}, 15_000);
