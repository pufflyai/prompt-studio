import { createHash } from "node:crypto";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { clipClientErrorText } from "pstdio-extensions/bridge/contract";
import { redactSensitiveText } from "pstdio-logging";
import { z } from "zod";
import { bearerTokenFrom } from "./features/automation/automation-policy";
import { apiLogger } from "./lib/logger";
import type { AppBindings } from "./types";

const text = z.string().transform(clipClientErrorText);
const detail = z.object({ message: text, stack: text.optional() }).strict();
const report = detail
  .extend({
    source: z.enum(["dashboard", "webview"]),
    connectionId: z.string().uuid().optional(),
    extensionId: text.optional(),
    viewId: text.optional(),
    causes: z.array(detail).max(16).default([]),
    url: text,
    appVersion: text,
  })
  .refine((value) =>
    value.source === "webview" ? Boolean(value.extensionId && value.viewId) : !value.extensionId && !value.viewId,
  );

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export const clientErrorLimiter = (
  onDropped: (count: number) => void,
  schedule = (fn: () => void) => {
    setTimeout(fn, 60_000).unref();
  },
) => {
  const clients = new Map<string, { seen: Map<string, number>; dropped: number }>();
  const expire = (client: string) => {
    const bucket = clients.get(client);
    if (!bucket) return;
    if (bucket.dropped) onDropped(bucket.dropped);
    bucket.dropped = 0;
    for (const [key, until] of bucket.seen) if (until <= Date.now()) bucket.seen.delete(key);
    if (bucket.seen.size) schedule(() => expire(client));
    else clients.delete(client);
  };
  return (client: string, key: string) => {
    let bucket = clients.get(client);
    if (!bucket && clients.size >= 128) {
      client = "overflow";
      bucket = clients.get(client);
    }
    if (!bucket) {
      bucket = { seen: new Map(), dropped: 0 };
      clients.set(client, bucket);
      schedule(() => expire(client));
    }
    const now = Date.now();
    for (const [id, until] of bucket.seen) if (until <= now) bucket.seen.delete(id);
    if (bucket.seen.size >= 30 || bucket.seen.has(key)) {
      bucket.dropped++;
      return false;
    }
    bucket.seen.set(key, now + 60000);
    return true;
  };
};

export const registerClientErrors = (app: OpenAPIHono<AppBindings>, runtimeToken?: string) => {
  const accept = clientErrorLimiter((count) =>
    apiLogger.error({ event: "client.error.dropped", count }, "Suppressed client errors"),
  );
  const path = "/v1/client-errors";
  app.post(path, bodyLimit({ maxSize: 320 * 1024 }), async (c) => {
    const parsed = report.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid client error report" }, 400);
    const token = bearerTokenFrom(c.req.raw) ?? "";
    const client = digest(JSON.stringify([runtimeToken ? token : "loopback", parsed.data.connectionId]));
    const secrets = [runtimeToken ?? "", token];
    const safe = (s: string) => clipClientErrorText(redactSensitiveText(s, secrets, 8192));
    const { source, message, stack, causes, appVersion, url, extensionId, viewId } = parsed.data;
    const frame = stack?.split("\n").find((line) => /^\s*at |@/.test(line)) ?? stack?.split("\n")[0];
    const key = digest(JSON.stringify([source, extensionId, message, frame]));
    if (!accept(client, key)) return c.body(null, 204);
    const cause = causes.reduceRight<unknown>(
      (inner, entry) => ({ message: safe(entry.message), stack: entry.stack && safe(entry.stack), cause: inner }),
      undefined,
    );
    apiLogger.error(
      {
        event: "client.error",
        source,
        extensionId: extensionId && safe(extensionId),
        viewId: viewId && safe(viewId),
        appVersion: safe(appVersion),
        url: safe(url.split(/[?#]/)[0]!),
        err: { message: safe(message), stack: stack && safe(stack), cause },
      },
      "Client error",
    );
    return c.body(null, 204);
  });
};
