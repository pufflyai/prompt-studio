import { supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { compatibleReleaseHost } from "../runtime/prepared-revision";
import {
  contributionPreviewDescriptorSchema,
  MAX_CONTRIBUTION_PREVIEW_BYTES,
  readContributionPreview,
} from "./contribution-preview";
import { embeddedRegistryResponse } from "./embedded-releases";
import { MAX_EXTENSION_PACKAGE_BYTES, packageSha256, unpackExtension } from "./package";
import { type ExtensionReleaseBundle, extensionReleaseBundleSchema, releaseBundleHost } from "./release-bundle";

export class ExtensionRegistryError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ExtensionRegistryError";
  }
}

export class ExtensionRegistryUnavailableError extends ExtensionRegistryError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ExtensionRegistryUnavailableError";
  }
}

const identity = z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/);
export const registryVersionSchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*))*)?$/,
  );
const releaseSchema = z.object({
  id: identity,
  version: registryVersionSchema,
  enginesPstdio: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  withdrawn: z.boolean(),
  displayName: z.string().max(200).nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  icon: z.string().nullable().optional(),
  extensionPack: z.array(identity).min(1).max(100).optional(),
  // A release date only describes the release; a missing or malformed one never blocks installation.
  publishedAt: z
    .unknown()
    .transform((value) => z.iso.datetime({ offset: true }).safeParse(value).data)
    .optional(),
  // An immutable release can acquire native variants for each new host toolchain.
  bundles: z.array(extensionReleaseBundleSchema).optional(),
  // Preview data can fail independently of an otherwise valid executable release.
  preview: z
    .unknown()
    .transform((value) => contributionPreviewDescriptorSchema.safeParse(value).data)
    .optional(),
});
export type RegistryRelease = z.infer<typeof releaseSchema>;
export const selectReleaseBundle = (release: RegistryRelease, target = releaseBundleHost()) => {
  const bundles = release.bundles?.filter(
    (bundle) =>
      bundle.sourceSha256 === release.sha256 && compatibleReleaseHost(bundle.host, release.enginesPstdio, target),
  );
  return bundles?.find((bundle) => bundle.host === target) ?? bundles?.[0];
};

const sourceSchema = z.object({ registry: z.string().url(), id: identity, version: registryVersionSchema });
export type RegistrySource = z.infer<typeof sourceSchema>;
export const registrySourceRef = (source: RegistrySource) => `psx:${JSON.stringify(sourceSchema.parse(source))}`;
export const parseRegistrySourceRef = (ref: string | null | undefined) => {
  if (!ref?.startsWith("psx:")) return null;
  try {
    return sourceSchema.parse(JSON.parse(ref.slice(4)));
  } catch {
    return null;
  }
};
export const chooseCompatibleRelease = (releases: RegistryRelease[], hostApi: string, includePrerelease = false) =>
  releases
    .filter(
      (release) =>
        !release.withdrawn &&
        (includePrerelease || !release.version.includes("-")) &&
        supportsExtensionApiVersion(release.enginesPstdio, hostApi),
    )
    .sort((a, b) => Bun.semver.order(b.version, a.version))[0] ?? null;

export const createRegistryClient = (registry: string, requestTimeoutMs = 10_000) => {
  const base = registry.replace(/\/$/, "");
  const url = URL.parse(base);
  if (
    !url ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  ) {
    throw new ExtensionRegistryError("PSX requires HTTPS (loopback HTTP is allowed for isolated tests)");
  }
  const request = async (path: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const embedded = embeddedRegistryResponse(base, path);
    if (embedded) return embedded;
    let response: Response;
    const deadline = AbortSignal.timeout(requestTimeoutMs);
    try {
      response = await fetch(`${base}${path}`, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
    } catch (error) {
      throw new ExtensionRegistryUnavailableError(
        "Extension registry is unreachable. Try again when the connection returns.",
        {
          cause: error,
        },
      );
    }
    if (response.status >= 500 || response.status === 408 || response.status === 429)
      throw new ExtensionRegistryUnavailableError(`PSX is unavailable (${response.status}). Try again later.`);
    if (!response.ok) throw new ExtensionRegistryError(`Extension registry request failed (${response.status})`);
    return response;
  };
  const idPath = (id: string) => identity.parse(id).replace(".", "/");
  const versions = async (id: string, signal?: AbortSignal) => {
    const response = await request(`/api/${idPath(id)}/versions`, signal);
    const text = await response.text().catch((cause) => {
      signal?.throwIfAborted();
      throw new ExtensionRegistryUnavailableError("The registry response was interrupted. Try again later.", { cause });
    });
    const body = z.object({ versions: z.array(releaseSchema) }).parse(JSON.parse(text));
    if (body.versions.some((release) => release.id !== id))
      throw new Error("Registry returned a different extension identity");
    return body.versions;
  };
  const latest = async (id: string, hostApi: string, signal?: AbortSignal, includePrerelease = false) => {
    const releases = await versions(id, signal);
    const release = chooseCompatibleRelease(releases, hostApi, includePrerelease);
    if (!release) throw new ExtensionRegistryError(`No released version of ${id} supports extension API ${hostApi}.`);
    return release;
  };
  const download = async (response: Response, limit = MAX_EXTENSION_PACKAGE_BYTES) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (!response.body) throw new ExtensionRegistryError("Extension package download is empty");
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > limit) throw new ExtensionRegistryError("Extension package is too large");
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  };
  const releasePath = (release: RegistryRelease) =>
    `/api/${idPath(release.id)}/${registryVersionSchema.parse(release.version)}`;
  const downloadSource = async (release: RegistryRelease, signal?: AbortSignal) => {
    const bytes = await download(await request(`${releasePath(release)}/file`, signal));
    if (packageSha256(bytes) !== release.sha256) throw new ExtensionRegistryError("Extension package SHA-256 mismatch");
    return bytes;
  };
  return {
    downloadSource,
    versions,
    latest,
    exact: async (id: string, version: string, hostApi: string, signal?: AbortSignal) => {
      registryVersionSchema.parse(version);
      const release = (await versions(id, signal)).find((item) => item.version === version && !item.withdrawn);
      if (!release || !supportsExtensionApiVersion(release.enginesPstdio, hostApi))
        throw new ExtensionRegistryError(`No compatible released version ${id}@${version}.`);
      return release;
    },
    catalog: async (cursor?: string, signal?: AbortSignal, apiVersion?: string) =>
      z
        .object({
          items: z
            .array(
              z.object({
                id: identity,
                displayName: z.string().max(200),
                description: z.string().max(4000),
                icon: z.string().nullable().optional(),
                extensionPack: z.array(identity).min(1).max(100).nullable().optional(),
              }),
            )
            .max(100),
          nextCursor: identity.nullable(),
        })
        .parse(
          await (
            await request(
              `/api/catalog?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}${apiVersion ? `&apiVersion=${encodeURIComponent(apiVersion)}` : ""}`,
              signal,
            )
          ).json(),
        ),
    preview: async (release: RegistryRelease, signal?: AbortSignal) => {
      if (release.preview?.schemaVersion !== 1) return;
      const response = await request(`${releasePath(release)}/preview/${release.preview.sha256}`, signal);
      const bytes = await download(response, MAX_CONTRIBUTION_PREVIEW_BYTES);
      if (packageSha256(bytes) !== release.preview.sha256)
        throw new ExtensionRegistryError("Contribution preview checksum mismatch.");
      return readContributionPreview(bytes, release).contributions;
    },
    downloadBundle: async (
      release: RegistryRelease,
      descriptor: ExtensionReleaseBundle,
      signal?: AbortSignal,
      expectedHost = releaseBundleHost(),
    ) => {
      const bundle = extensionReleaseBundleSchema.parse(descriptor);
      if (
        !compatibleReleaseHost(bundle.host, release.enginesPstdio, expectedHost) ||
        bundle.sourceSha256 !== release.sha256
      )
        throw new ExtensionRegistryError("Extension runtime bundle does not match the release and host.");
      const response = await request(`${releasePath(release)}/bundles/${bundle.sha256}`, signal);
      const bytes = await download(response, bundle.sizeBytes);
      if (bytes.byteLength !== bundle.sizeBytes || packageSha256(bytes) !== bundle.sha256)
        throw new ExtensionRegistryError("Extension runtime bundle checksum or size mismatch.");
      return bytes;
    },
    prepare: async (release: RegistryRelease, target: string, signal?: AbortSignal) => {
      const bytes = await downloadSource(release, signal);
      try {
        await unpackExtension(bytes, target, release);
      } catch (error) {
        throw new ExtensionRegistryError(error instanceof Error ? error.message : "Invalid extension package", {
          cause: error,
        });
      }
      return { path: target, ref: registrySourceRef({ registry: base, id: release.id, version: release.version }) };
    },
  };
};
