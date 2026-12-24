import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import approvals from "./fresh-install-approvals.json";

interface Approval {
  approvedBy: string;
  approvedAt: string;
  reason: string;
  packages: Record<string, string[]>;
}

const minimumAgeSeconds = 86400;

export const approvedReleases = (consumer: string, records: Approval[] = approvals, now = Date.now()) => {
  const key = consumer.replaceAll("\\", "/");
  return records.flatMap(({ approvedBy, approvedAt, reason, packages }) => {
    const age = now - Date.parse(approvedAt);
    if (
      !approvedBy.trim() ||
      !reason.trim() ||
      !Number.isFinite(age) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(approvedAt)
    )
      throw new Error("Fresh install exceptions require a maintainer, UTC approval time and justification.");
    if (age < 0 || age >= minimumAgeSeconds * 1000 || !Object.hasOwn(packages, key)) return [];
    const releases = packages[key]!;
    for (const release of releases) {
      if (
        typeof release !== "string" ||
        !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+@\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(release)
      )
        throw new Error(`Expected an exact package@version for ${consumer}, received ${release}`);
    }
    return releases;
  });
};

export const freshInstallArgs = (
  root: string,
  directory: string,
  consumer: string,
  records?: Approval[],
  now?: number,
) => {
  const configPath = join(directory, "fresh-install.bunfig.toml");
  const releaseConfig = JSON.parse(readFileSync(join(root, ".changeset/config.json"), "utf8")) as { fixed: string[][] };
  const ownPackages = releaseConfig.fixed.flat().filter((name) => name.startsWith("@pstdio/"));
  const exceptions = approvedReleases(consumer, records, now);
  writeFileSync(
    configPath,
    `[install]\nminimumReleaseAgeExcludes = ${JSON.stringify([...ownPackages, ...exceptions])}\n`,
  );
  return ["install", `--minimum-release-age=${minimumAgeSeconds}`, `--config=${configPath}`];
};
