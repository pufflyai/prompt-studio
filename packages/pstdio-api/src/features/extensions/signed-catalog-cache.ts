import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { catalogTrust, catalogUrl, verifySignedCatalog } from "pstdio-extensions/distribution";
import { withFileMutationLock } from "pstdio-paths";
import { ResponseBodyLimitError, readBoundedBody } from "./extension-connection-transport";

// Only verified fresh or cached envelopes carry this in-process provenance.
const verified = Symbol("verified signed extension catalog");
export const isVerifiedSignedCatalog = (catalog: object) => verified in catalog;

type CatalogFetch = (url: string, init: RequestInit) => Promise<Response>;

const readCache = (path: string) => {
  try {
    const cached = JSON.parse(readFileSync(path, "utf8"));
    if (
      !Number.isSafeInteger(cached.sequence) ||
      cached.sequence < 0 ||
      typeof cached.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(cached.digest) ||
      typeof cached.envelope !== "string"
    )
      throw new Error();
    return cached as { sequence: number; digest: string; envelope: string };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error("Invalid signed catalog cache.");
  }
};

const download = async (url: string, request: CatalogFetch) => {
  let response: Response;
  try {
    response = await request(url, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  } catch {
    return;
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 500 && response.status < 600) return;
    throw new Error(`Catalog request rejected (HTTP ${response.status}).`);
  }
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBody(response.body);
  } catch (error) {
    if (error instanceof ResponseBodyLimitError) throw error;
    return;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
};

export const loadSignedCatalog = async (
  configured: string,
  trustPath: string | undefined,
  home: string,
  request: CatalogFetch = fetch,
) => {
  const url = catalogUrl(configured);
  if (!trustPath || !isAbsolute(trustPath))
    throw new Error("PSTDIO_EXTENSION_CATALOG_TRUST_FILE must be an absolute path.");
  const readTrust = () => catalogTrust(readFileSync(trustPath, "utf8"), url);
  const identity = readTrust().id;
  const key = createHash("sha256")
    .update(JSON.stringify([url, identity]))
    .digest("hex");
  const directory = join(home, "cache", "signed-extension-catalog");
  const path = join(directory, key + ".json");
  const fresh = await download(url, request);
  mkdirSync(directory, { recursive: true });
  // Response arrival can race across hosts. Check the high-water mark and publish under one file lock.
  return withFileMutationLock(path, () => {
    const trust = readTrust();
    if (trust.id !== identity) throw new Error("Catalog trust changed while fetching.");
    const cached = readCache(path);
    const envelope = fresh ?? cached?.envelope;
    if (envelope === undefined) throw new Error("Catalog unavailable and no verified cache is available.");
    const { catalog, sequence, digest } = verifySignedCatalog(envelope, trust);
    if (cached && (sequence < cached.sequence || (sequence === cached.sequence && digest !== cached.digest)))
      throw new Error("Catalog sequence regressed or was reused with different content.");
    if (fresh !== undefined && fresh !== cached?.envelope) {
      const temp = path + "." + randomUUID();
      try {
        writeFileSync(temp, JSON.stringify({ sequence, digest, envelope }), { flag: "wx", mode: 0o600 });
        renameSync(temp, path);
      } finally {
        rmSync(temp, { force: true });
      }
    }
    return Object.assign(catalog, { [verified]: true });
  });
};
