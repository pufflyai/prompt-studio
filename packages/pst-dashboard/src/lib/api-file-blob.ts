const previewTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "text/plain",
]);

// A blob document inherits the dashboard origin. Keep uploaded scripts and active documents
// as downloads so opening a file cannot read the browser session or call the API as its owner.
export const safeApiFileBlob = (blob: Blob) =>
  previewTypes.has(blob.type.split(";", 1)[0] ?? "") ? blob : new Blob([blob], { type: "application/octet-stream" });

// An <img> never runs SVG scripts, and a data URL document has an opaque origin that cannot read the
// browser session. So SVG previews use a data URL; other files keep the safe blob URL.
export const apiFileDisplayUrl = async (blob: Blob) =>
  blob.type.split(";", 1)[0] === "image/svg+xml"
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await blob.text())}`
    : URL.createObjectURL(safeApiFileBlob(blob));
