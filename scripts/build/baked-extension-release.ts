export const bakedExtensionReleaseRef = (runtimeRef = process.env.PSTDIO_DEFAULT_EXTENSION_RELEASE_REF) => {
  const ref = runtimeRef?.trim() || "psx:https://base.prompt.studio/psx";
  if (!ref.startsWith("psx:")) throw new Error("The runtime release override must be a PSX URL.");
  const url = new URL(ref.slice(4));
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("The baked PSX registry must be an HTTPS URL without credentials, query, or fragment.");
  return ref;
};
