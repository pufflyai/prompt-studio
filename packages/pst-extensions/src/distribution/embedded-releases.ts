import { readFileSync } from "node:fs";
import type { RegistryRelease } from "./registry";

export interface EmbeddedRegistrySeed {
  registry: string;
  /** Optional development checkout for the explicitly selected Records host. */
  records?: EmbeddedRegistrySeed["releases"];
  releases: Record<string, { release: RegistryRelease; source: string; runtime?: string }>;
}
declare const PSTDIO_BUILD_EXTENSION_SEED: EmbeddedRegistrySeed | undefined;
// Preparation workers receive their host environment after startup; resolve this when used.
const containerSeed = () =>
  process.env.PSTDIO_EXTENSION_SEED_MANIFEST
    ? (JSON.parse(readFileSync(process.env.PSTDIO_EXTENSION_SEED_MANIFEST, "utf8")) as EmbeddedRegistrySeed)
    : undefined;

export const embeddedRegistrySeed = () => {
  const seed = typeof PSTDIO_BUILD_EXTENSION_SEED === "undefined" ? containerSeed() : PSTDIO_BUILD_EXTENSION_SEED;
  if (seed?.records && process.env.PSTDIO_EXPERIMENTAL_SQLITE === "1")
    return { registry: seed.registry, releases: seed.records };
  return seed;
};

export const embeddedRegistryRelease = (registry: string, id: string) => {
  const seed = embeddedRegistrySeed();
  if (!seed || seed.registry !== registry.replace(/\/$/, "")) return;
  return seed.releases[id];
};

/** Supplies published bytes; the ordinary registry downloader still verifies hashes and unpacks them. */
export const embeddedRegistryResponse = (registry: string, path: string) => {
  const match = /^\/api\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)\/([^/]+)\/(file|bundles)(?:\/([a-f0-9]{64}))?$/.exec(
    path,
  );
  if (!match) return;
  const [, publisher, name, version, kind, hash] = match;
  const seed = embeddedRegistryRelease(registry, `${publisher}.${name}`);
  if (!seed || seed.release.version !== version) return;
  let file: string | undefined;
  if (kind === "file" && !hash) file = seed.source;
  else if (seed.release.bundles?.some((bundle) => bundle.sha256 === hash)) file = seed.runtime;
  if (file) return new Response(Bun.file(file).stream());
};
