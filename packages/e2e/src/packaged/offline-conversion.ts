import { join } from "node:path";
export async function migrateBackup(direction: "upgrade" | "rollback", backup: string, output: string) {
  const script = join(import.meta.dirname, "../../../pst-api/scripts/migrate-backup.ts");
  const child = Bun.spawn([process.execPath, "--no-env-file", script, direction, backup, output], {
    stdout: "pipe",
    stderr: "inherit",
  });
  const ready = (await new Response(child.stdout).text()).trim().split("\n").at(-1);
  if ((await child.exited) !== 0 || !ready) throw Error("Offline conversion failed");
  return ready;
}
