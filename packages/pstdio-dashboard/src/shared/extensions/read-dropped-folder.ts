// Installed dependencies are not uploaded. The host installs them itself.
const skippedDirectories = new Set(["node_modules", ".git"]);

const readBatch = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

// A directory reader returns its entries in batches and signals the end with an empty one.
const readAllEntries = async (directory: FileSystemDirectoryEntry) => {
  const reader = directory.createReader();
  const entries: FileSystemEntry[] = [];
  for (let batch = await readBatch(reader); batch.length > 0; batch = await readBatch(reader)) {
    entries.push(...batch);
  }
  return entries;
};

const readFile = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

const collectFiles = async (directory: FileSystemDirectoryEntry, prefix: string): Promise<File[]> => {
  const files: File[] = [];
  for (const entry of await readAllEntries(directory)) {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory && !skippedDirectories.has(entry.name)) {
      files.push(...(await collectFiles(entry as FileSystemDirectoryEntry, `${path}/`)));
    }
    if (entry.isFile) {
      const file = await readFile(entry as FileSystemFileEntry);
      files.push(new File([file], path, { type: file.type }));
    }
  }
  return files;
};

/** Reads fresh file references with names relative to the dropped directory. */
export const readDroppedFolder = async (directory: FileSystemDirectoryEntry) => ({
  name: directory.name,
  files: await collectFiles(directory, ""),
});

export const chooseDeviceFolder = (select: (folder: { kind: "upload"; name: string; files: File[] }) => void) => {
  const input = document.createElement("input");
  input.type = "file";
  input.webkitdirectory = true;
  input.onchange = () => {
    const entries = Array.from(input.files ?? []);
    const name = entries[0]?.webkitRelativePath.split("/")[0];
    if (!name) return;
    const files = entries.flatMap((file) => {
      const relative = file.webkitRelativePath.slice(name.length + 1);
      if (relative.split("/").some((part) => skippedDirectories.has(part))) return [];
      return [new File([file], relative, { type: file.type })];
    });
    select({ kind: "upload", name, files });
  };
  input.click();
};
