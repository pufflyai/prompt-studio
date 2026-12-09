// Stable builds use the qualified registry independently of bundled Git sources.
// Patch builds inherit the choice from their reviewed stable source.
const stableRegistryOrigin: string | undefined = "https://base.prompt.studio/psx";

export const bakedExtensionReleaseRef = (
  bundledRef: string,
  runtimeRef = process.env.PSTDIO_DEFAULT_EXTENSION_RELEASE_REF,
  channel = process.env.PSTDIO_BUILD_RELEASE_CHANNEL,
  stableOrigin: string | undefined = stableRegistryOrigin,
) => {
  const ref = runtimeRef?.trim() || (channel === "stable" && stableOrigin ? `psx:${stableOrigin}` : "");
  if (!ref) return bundledRef;
  if (!ref.startsWith("psx:")) throw new Error("The runtime release override must be a PSX URL.");
  const url = new URL(ref.slice(4));
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("The baked PSX registry must be an HTTPS URL without credentials, query, or fragment.");
  return ref;
};
