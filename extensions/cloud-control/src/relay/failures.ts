import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { MonitoringAccessError, MonitoringUnavailableError, openMonitoring } from "./connection";
import { type WindowRange, windows } from "./model";

const timestamp = z.string().regex(/^\d{19}$/);
const cursorSchema = z.object({
  start: timestamp,
  end: timestamp,
  deploymentId: z.string(),
  managerOrigin: z.url(),
  seen: z.record(z.string().max(80), z.number().int().min(0).max(200)),
});
const failures = z
  .array(
    z.object({
      timestamp,
      service: z.enum(["relay", "manager"]),
      code: z.string().regex(/^[a-z_]{1,80}$/),
      cause: z.string().max(300).optional(),
    }),
  )
  .max(200);
export const readFailures = async (ctx: CommandContext, range: WindowRange, before?: string) => {
  const { deployment, query, assertCurrent } = await openMonitoring(ctx);
  const now = BigInt(Date.now()) * 1_000_000n;
  let cursor = {
    start: String(now - BigInt(windows[range]) * 1_000_000_000n),
    end: String(now),
    seen: {} as Record<string, number>,
    deploymentId: deployment.id,
    managerOrigin: deployment.managerOrigin,
  };
  if (before) {
    try {
      cursor = cursorSchema.parse(JSON.parse(Buffer.from(z.string().max(2048).parse(before), "base64url").toString()));
    } catch {
      throw new Error("Invalid failure cursor");
    }
  }
  if (
    cursor.deploymentId !== deployment.id ||
    cursor.managerOrigin !== deployment.managerOrigin ||
    BigInt(cursor.end) > now ||
    BigInt(cursor.start) > BigInt(cursor.end) ||
    BigInt(cursor.end) - BigInt(cursor.start) > 30n * 86400n * 1_000_000_000n
  )
    throw new Error("Invalid failure window");
  const search = new URLSearchParams({
    start: cursor.start,
    end: before ? String(BigInt(cursor.end) + 1n) : cursor.end,
  });
  const page = failures
    .parse(await query("/failures", search))
    .sort(
      (a, b) =>
        b.timestamp.localeCompare(a.timestamp) || a.service.localeCompare(b.service) || a.code.localeCompare(b.code),
    );
  const skipped: Record<string, number> = {};
  const rows = page.filter((row) => {
    const key = `${row.service}:${row.code}`;
    if (row.timestamp !== cursor.end) return true;
    skipped[key] = (skipped[key] ?? 0) + 1;
    return skipped[key] > (cursor.seen[key] ?? 0);
  });
  const oldest = page.at(-1)?.timestamp;
  const seen: Record<string, number> = {};
  for (const row of page)
    if (row.timestamp === oldest) {
      const key = `${row.service}:${row.code}`;
      seen[key] = (seen[key] ?? 0) + 1;
    }
  const boundaryLimited = page.length === 200 && Object.values(seen).reduce((sum, count) => sum + count, 0) === 200;
  const end = boundaryLimited && oldest ? String(BigInt(oldest) - 1n) : oldest;
  const next =
    page.length === 200 && end && BigInt(end) >= BigInt(cursor.start)
      ? Buffer.from(JSON.stringify({ ...cursor, end, seen: boundaryLimited ? {} : seen })).toString("base64url")
      : null;
  await assertCurrent();
  return { deployment, rows, next, boundaryLimited, truncated: page.length === 200 };
};

export async function readLogPage(ctx: CommandContext, range: WindowRange, before?: string) {
  try {
    return { status: "ok" as const, page: await readFailures(ctx, range, before) };
  } catch (error) {
    if (error instanceof MonitoringUnavailableError) return { status: "unavailable" as const };
    if (error instanceof MonitoringAccessError) return { status: "access" as const, message: error.message };
    throw error;
  }
}
