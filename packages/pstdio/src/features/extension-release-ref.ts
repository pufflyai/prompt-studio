declare const PSTDIO_BUILD_EXTENSION_RELEASE_REF: string | undefined;
export const DEFAULT_EXTENSION_RELEASE_REF =
  typeof PSTDIO_BUILD_EXTENSION_RELEASE_REF === "string"
    ? PSTDIO_BUILD_EXTENSION_RELEASE_REF
    : "psx:https://base.prompt.studio/psx";
