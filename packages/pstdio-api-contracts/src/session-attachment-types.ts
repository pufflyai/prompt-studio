export const maxSessionAttachmentBytes = 25 * 1024 * 1024;

const formatsWithMimeFallback = {
  avif: "image/avif",
  bmp: "image/bmp",
  csv: "text/csv",
  gif: "image/gif",
  heic: "image/heic",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  md: "text/markdown",
  pdf: "application/pdf",
  png: "image/png",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
  txt: "text/plain",
  webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

// Known formats provide MIME hints. Text uploads do not need a registered extension.
export const sessionAttachmentMimeTypesByExtension = {
  ...formatsWithMimeFallback,
  c: "text/plain",
  cc: "text/plain",
  cpp: "text/plain",
  cs: "text/plain",
  css: "text/css",
  cxx: "text/plain",
  go: "text/plain",
  h: "text/plain",
  hpp: "text/plain",
  html: "text/html",
  java: "text/plain",
  js: "application/javascript",
  jsx: "text/plain",
  json: "application/json",
  jsonc: "application/json",
  kt: "text/plain",
  kts: "text/plain",
  lua: "text/plain",
  markdown: "text/markdown",
  mjs: "application/javascript",
  php: "text/plain",
  py: "text/plain",
  rb: "text/plain",
  rs: "text/plain",
  sh: "text/plain",
  sql: "text/plain",
  swift: "text/plain",
  toml: "text/plain",
  ts: "text/plain",
  tsx: "text/plain",
  vue: "text/plain",
  xml: "text/xml",
  yaml: "text/plain",
  yml: "text/plain",
} as const;

const knownTypes = new Map<string, string>(Object.entries(sessionAttachmentMimeTypesByExtension));
const extensionlessTypes = new Set<string>(Object.values(formatsWithMimeFallback));

export const sessionAttachmentMimeType = (name: string, mimeType?: string | null) => {
  const baseName = name.split(/[\\/]/).pop() ?? name;
  const dot = baseName.lastIndexOf(".");
  if (dot > 0 && dot < baseName.length - 1) return knownTypes.get(baseName.slice(dot + 1).toLowerCase());
  const type = mimeType?.split(";")[0]?.trim().toLowerCase();
  return type && extensionlessTypes.has(type) ? type : undefined;
};
