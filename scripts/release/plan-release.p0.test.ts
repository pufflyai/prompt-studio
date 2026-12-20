import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareCandidate, reserveCandidate, validatePublication } from "./plan-release";

test("main can move before selection and between fixes without changing a release", () => {
  const root = mkdtempSync(join(tmpdir(), "stable-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const commit = (file: string) => {
    writeFileSync(join(root, file), file);
    git("add", file);
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("init", "-q", "--bare", "remote.git");
    git("remote", "add", "origin", join(root, "remote.git"));
    const base = commit("version");
    const feature = commit("unrelated");
    const fix = commit("repair");
    const followup = commit("followup");
    git("push", "origin", "main");
    const first = prepareCandidate(root, base, "");
    expect(first.commit).toBe(base);
    reserveCandidate(root, "1.2.0", first, "1/1");
    expect(() => reserveCandidate(root, "1.2.0", prepareCandidate(root, feature, ""), "2/1")).toThrow();
    const repaired = prepareCandidate(root, base, fix);
    expect(git("ls-tree", "--name-only", repaired.commit)).toBe("repair\nversion");
    const reservation = reserveCandidate(root, "1.2.0", repaired, "3/1");
    const replay = prepareCandidate(root, base, fix);
    expect(replay.commit).toBe(repaired.commit);
    expect(reserveCandidate(root, "1.2.0", replay, "4/1")).not.toBe(reservation);
    const updated = prepareCandidate(root, base, `${fix},${followup}`);
    reserveCandidate(root, "1.2.0", updated, "5/1");
    expect(git("rev-parse", "HEAD^")).toBe(repaired.commit);
    expect(() => reserveCandidate(root, "1.2.0", first, "1/1")).toThrow();
    expect(() => prepareCandidate(root, repaired.commit, "")).toThrow();
    expect(() => prepareCandidate(root, base, "main")).toThrow();
    expect(
      git("ls-remote", "origin", "refs/heads/release/1.2.0", "refs/tags/pstdio@1.2.0^{}")
        .split("\n")
        .map((line) => line.split("\t")[0]),
    ).toEqual([updated.commit, updated.commit]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("one published CLI platform freezes the candidate even before the host ships", () => {
  const host = { name: "pstdio", version: "1.2.0", npmVersions: ["1.1.0"] };
  expect(() => validatePublication([host, { ...host, name: "@pstdio/cli-win-x64", npmVersions: ["1.2.0"] }])).toThrow(
    "publish job",
  );
  expect(() => validatePublication([{ ...host, npmVersions: null }])).toThrow("Trusted publishing");
});
