import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { packExtensionSource } from "pstdio-extensions/distribution";
import { expectRejection } from "../../test-utils/expect-rejection";
import { prepareNamedSource } from "./extension-source-checkout";

const globals = globalThis as typeof globalThis & {
  PSTDIO_BUILD_EXTENSION_BOOTSTRAP?: {
    registry: string;
    releases: Record<string, { version: string; sha256: string }>;
  };
};

const cases = [legacyExtensionApi, recordsExtensionApi].flatMap((mode) =>
  ["active", "withdrawn", "tampered", "different_api"].map((state) => [state, mode] as const),
);
test.each(cases)("initial tool recovery preserves the %s release contract for %j", async (state, mode) => {
  const root = await mkdtemp(join(tmpdir(), "initial-release-"));
  const source = join(root, "source");
  await mkdir(source);
  const packages = new Map<string, Awaited<ReturnType<typeof packExtensionSource>>>();
  for (const version of ["1.0.0", "1.0.1"]) {
    await Bun.write(
      join(source, "package.json"),
      JSON.stringify({
        publisher: "alice",
        name: "notes",
        version,
        main: "extension.ts",
        engines: {
          pstdio: `^${
            state === "different_api" && version === "1.0.0"
              ? (mode.storage === "legacy" ? recordsExtensionApi : legacyExtensionApi).apiVersion
              : mode.apiVersion
          }`,
        },
      }),
    );
    await Bun.write(join(source, "extension.ts"), "export default {};");
    packages.set(version, await packExtensionSource(source));
  }
  const registry = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/api/alice/notes/versions")
        return Response.json({
          versions: [...packages.values()].map((packed) => ({
            ...packed.manifest,
            sha256: packed.sha256,
            withdrawn: state === "withdrawn" && packed.manifest.version === "1.0.0",
          })),
        });
      const version = /^\/api\/alice\/notes\/([^/]+)\/file$/.exec(path)?.[1];
      const packed = version && packages.get(version);
      return packed ? new Response(packed.bytes) : new Response(null, { status: 404 });
    },
  });
  const previous = globals.PSTDIO_BUILD_EXTENSION_BOOTSTRAP;
  globals.PSTDIO_BUILD_EXTENSION_BOOTSTRAP = {
    registry: registry.url.origin,
    releases: {
      "alice.notes": {
        version: "1.0.0",
        sha256: state === "tampered" ? "f".repeat(64) : packages.get("1.0.0")!.sha256,
      },
    },
  };
  try {
    const prepared = prepareNamedSource(
      "alice.notes",
      join(root, "selected"),
      undefined,
      undefined,
      `psx:${registry.url.origin}`,
      true,
      mode,
    );
    if (state === "tampered") await expectRejection(prepared).toThrow("differs from the verified host bootstrap");
    else {
      const result = await prepared;
      expect((await Bun.file(join(result.path, "package.json")).json()).version).toBe(
        state === "withdrawn" || state === "different_api" ? "1.0.1" : "1.0.0",
      );
    }
  } finally {
    if (previous === undefined) delete globals.PSTDIO_BUILD_EXTENSION_BOOTSTRAP;
    else globals.PSTDIO_BUILD_EXTENSION_BOOTSTRAP = previous;
    await registry.stop();
    await rm(root, { recursive: true, force: true });
  }
});
