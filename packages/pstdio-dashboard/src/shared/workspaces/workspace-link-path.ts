const cleanSegments = (path: string) => {
  const result: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!result.length) throw new Error("This path is outside the session workspace.");
      result.pop();
    } else result.push(segment);
  }
  return result;
};

const isWindowsPath = (path: string) => /^[a-z]:\//i.test(path);

const absoluteWorkspaceRelativePath = (path: string, normalizedRoot: string) => {
  const windows = isWindowsPath(path);
  if (windows !== isWindowsPath(normalizedRoot)) return null;
  const source = cleanSegments(path);
  const base = cleanSegments(normalizedRoot);
  const matches = base.every((part, index) =>
    windows ? part.toLowerCase() === source[index]?.toLowerCase() : part === source[index],
  );
  return matches ? source.slice(base.length).join("/") : null;
};

export const isAbsolutePathOutsideWorkspace = (path: string, root: string) => {
  const normalizedRoot = root.replaceAll("\\", "/");
  const windowsRoot = isWindowsPath(normalizedRoot) || normalizedRoot.startsWith("//");
  return (
    /^(?:[a-z]:)?\/(?!\/)/i.test(path) &&
    isWindowsPath(path) === windowsRoot &&
    absoluteWorkspaceRelativePath(path, normalizedRoot) === null
  );
};

export const workspaceLinkPath = (path: string, root: string | null) => {
  if (!isWindowsPath(path) && !path.startsWith("/")) {
    const relative = cleanSegments(path).join("/");
    if (!relative) throw new Error("Select a file inside the session workspace.");
    return relative;
  }
  if (!root) throw new Error("The session workspace has no local file root.");
  const relative = absoluteWorkspaceRelativePath(path, root.replaceAll("\\", "/"));
  if (!relative) throw new Error("This path is outside the session workspace.");
  return relative;
};
