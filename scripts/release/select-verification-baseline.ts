export const selectVerificationBaseline = (version: string, releases: Array<{ tagName: string }>) => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid stable candidate version: ${version}`);
  const tags = releases
    .map(({ tagName }) => tagName)
    .filter((tag) => /^pstdio@\d+\.\d+\.\d+$/.test(tag) && Bun.semver.order(tag.slice(7), version) < 0)
    .sort((left, right) => Bun.semver.order(right.slice(7), left.slice(7)));
  if (!tags[0]) throw new Error(`No published stable pstdio release older than ${version}`);
  return tags[0];
};

if (import.meta.main) {
  const releases = (await Bun.stdin.json()) as Array<{ tagName: string }>;
  console.log(selectVerificationBaseline(process.argv[2] ?? "", releases));
}
