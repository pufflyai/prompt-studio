import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, opendir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HarnessContext } from "@pstdio/sdk/extensions";

const identity = async (pid: number) => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    if (process.platform === "linux") {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      const start = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
      if (!start) throw new Error("restricted_cleanup_owner_unproven");
      return start;
    }
    const start = execFileSync("/bin/ps", ["-p", String(pid), "-o", "lstart="], {
      encoding: "utf8",
      timeout: 1000,
      env: { PATH: "/usr/bin:/bin" },
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!start) throw new Error("restricted_cleanup_owner_unproven");
    return start;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { status?: number; stdout?: string };
    if (process.platform === "linux" && failure.code === "ENOENT") return null;
    if (process.platform === "darwin" && failure.status === 1 && !failure.stdout?.trim()) return null;
    throw new Error("restricted_cleanup_owner_unproven");
  }
};

const readOwnedJson = async (path: string) => {
  const stat = await lstat(path);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size > 1024 ||
    (stat.mode & 0o077) !== 0 ||
    stat.uid !== process.getuid?.()
  )
    throw new Error("restricted_cleanup_owner_unproven");
  return JSON.parse(await readFile(path, "utf8"));
};

export const restrictedPiDirectory = async (ctx: Pick<HarnessContext, "extensionId" | "projectId">) => {
  if (!ctx.extensionId || !ctx.projectId) throw new Error("restricted_cleanup_owner_unproven");
  const authority = createHash("sha256")
    .update(JSON.stringify([process.env.PSTDIO_HOME ?? homedir(), ctx.extensionId, ctx.projectId]))
    .digest("hex");
  const directory = join(await realpath("/tmp"), `pstdio-pi-restricted-${authority}`);
  let created = false;
  try {
    await mkdir(directory, { mode: 0o700 });
    created = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())
    throw new Error("restricted_cleanup_owner_unproven");
  const marker = join(directory, ".owner.json");
  if (created) {
    const temporary = join(directory, `.owner-${crypto.randomUUID()}`);
    await writeFile(temporary, JSON.stringify({ authority }), { mode: 0o600 });
    await rename(temporary, marker);
  }
  // Another worker can be publishing the initial marker atomically.
  const until = Date.now() + 1000;
  while (true) {
    try {
      if ((await readOwnedJson(marker)).authority !== authority) throw new Error("restricted_cleanup_owner_unproven");
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || Date.now() >= until) throw error;
      await Bun.sleep(20);
    }
  }
  return directory;
};

export const cleanupRestrictedPi = async (ctx: Pick<HarnessContext, "extensionId" | "projectId">) => {
  const directory = await restrictedPiDirectory(ctx);
  let count = 0;
  for await (const entry of await opendir(directory)) {
    if (entry.name === ".owner.json") continue;
    if (++count > 100 || !entry.name.startsWith("run-") || !entry.isDirectory() || entry.isSymbolicLink())
      throw new Error("restricted_cleanup_owner_unproven");
    const root = join(directory, entry.name);
    const match = /^run-(\d+)-([a-f0-9]{64})-(\d+)-[a-zA-Z0-9]+$/.exec(entry.name);
    if (!match) throw new Error("restricted_cleanup_owner_unproven");
    const pid = Number(match[1]);
    const deadline = Number(match[3]);
    const stat = await lstat(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!stat) continue;
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o077) !== 0 ||
      stat.uid !== process.getuid?.() ||
      !Number.isSafeInteger(pid) ||
      pid <= 0 ||
      !Number.isSafeInteger(deadline) ||
      deadline <= 0
    )
      throw new Error("restricted_cleanup_owner_unproven");
    const current = await identity(pid);
    const hash = current && createHash("sha256").update(current).digest("hex");
    if (hash !== match[2] || Date.now() > deadline + 2000) await rm(root, { recursive: true, force: true });
  }
  return directory;
};

export const createRestrictedPiRoot = async (
  ctx: Pick<HarnessContext, "extensionId" | "projectId">,
  deadline: number,
) => {
  const directory = await cleanupRestrictedPi(ctx);
  const owner = await identity(process.pid);
  if (!owner) throw new Error("restricted_cleanup_owner_unproven");
  const hash = createHash("sha256").update(owner).digest("hex");
  // Atomic creation records ownership before another worker can observe the directory.
  return mkdtemp(join(directory, `run-${process.pid}-${hash}-${deadline}-`));
};
