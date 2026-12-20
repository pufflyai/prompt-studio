export const maxSessionAttachmentBytes = 25 * 1024 * 1024;

const previewImages = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jfif: "image/jpeg",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
} as const;

const formatsWithMimeFallback = {
  ...previewImages,
  csv: "text/csv",
  heic: "image/heic",
  md: "text/markdown",
  pdf: "application/pdf",
  tif: "image/tiff",
  tiff: "image/tiff",
  txt: "text/plain",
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
const previewTypes = new Set<string>([...Object.values(previewImages), "image/vnd.microsoft.icon"]);

export const sessionAttachmentMimeType = (name: string, mimeType?: string | null) => {
  const baseName = name.split(/[\\/]/).pop() ?? name;
  const dot = baseName.lastIndexOf(".");
  if (dot > 0 && dot < baseName.length - 1) return knownTypes.get(baseName.slice(dot + 1).toLowerCase());
  const type = mimeType?.split(";")[0]?.trim().toLowerCase();
  return type && extensionlessTypes.has(type) ? type : undefined;
};

export const canPreviewChatImage = (name: string, mimeType?: string) => {
  const type = mimeType?.split(";")[0]?.trim().toLowerCase();
  return previewTypes.has(type ?? "") || previewTypes.has(sessionAttachmentMimeType(name) ?? "");
};
