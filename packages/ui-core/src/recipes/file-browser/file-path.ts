export const fileName = (path: string) => path.split("/").at(-1) ?? path;

export const parentDirectory = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export const ancestorDirectories = (path: string) => {
  const ancestry = [];
  for (let folder = parentDirectory(path); folder; folder = parentDirectory(folder)) ancestry.push(folder);
  return ancestry;
};

export const isWithinPath = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

export const relocateFilePath = (path: string, source: string, destination: string) =>
  isWithinPath(path, source) ? destination + path.slice(source.length) : path;
