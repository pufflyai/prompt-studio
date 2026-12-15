const gitCommitPattern = /^[0-9a-f]{40}$/i;

export const parseExtensionSourceRef = (sourceRef: string | null) => {
  if (!sourceRef) return null;
  const pathSeparator = sourceRef.lastIndexOf("#");
  const commitSeparator = sourceRef.lastIndexOf("@", pathSeparator);
  if (pathSeparator < 1 || commitSeparator < 1) return null;
  const commit = sourceRef.slice(commitSeparator + 1, pathSeparator);
  const path = sourceRef.slice(pathSeparator + 1);
  const url = sourceRef.slice(0, commitSeparator);
  if (!(url.startsWith("https://") || url.startsWith("file://")) || !path || !gitCommitPattern.test(commit))
    return null;
  return { commit: commit.toLowerCase(), path, url };
};
