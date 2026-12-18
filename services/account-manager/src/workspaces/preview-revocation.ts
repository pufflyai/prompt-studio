import { z } from "zod";
import { DeviceAccessDenied } from "../renewal-errors";
import type { ControllerOptions } from "./controller";

import { recoverPreviews } from "./preview-recovery";

interface Service {
  managerOrigin: string;
  previewServiceToken?: string;
  controller: ControllerOptions;
}

const pending = z.object({ keys: z.array(z.object({ principalId: z.uuid(), keyId: z.uuid() })).max(32) });

async function command(service: Service, body: unknown, request: typeof fetch) {
  if (!service.previewServiceToken) throw new Error("Missing preview service credential");
  const response = await request(`${service.managerOrigin}/v1/workspace-access/preview-keys`, {
    method: "POST",
    headers: { authorization: `Bearer ${service.previewServiceToken}`, "content-type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(3000),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401) throw new DeviceAccessDenied();
    throw new Error("Preview key service unavailable");
  }
  return response.json();
}

async function revokeKey(service: Service, principalId: string, keyId: string, request: typeof fetch) {
  const response = await request(new URL(`/v1/principals/${principalId}/keys/${keyId}`, service.controller.origin), {
    method: "DELETE",
    headers: { authorization: `Bearer ${service.controller.operatorToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Controller key revocation failed");
  }
  z.object({ revoked: z.literal(true) }).parse(await response.json());
}

export async function registerPreviewKey(
  service: Service,
  grant: string,
  key: { principalId: string; keyId: string; expires: number },
  request: typeof fetch,
) {
  try {
    const result = await command(
      service,
      {
        action: "register",
        grant,
        principalId: key.principalId,
        keyId: key.keyId,
        expiresAt: new Date(key.expires).toISOString(),
      },
      request,
    );
    z.object({ registered: z.literal(true) }).parse(result);
  } catch (error) {
    // No grant or invitation has been created. Discard the unused credential even on a lost response.
    await revokeKey(service, key.principalId, key.keyId, request).catch(() =>
      console.warn("Could not revoke unused preview key"),
    );
    throw error;
  }
}

export async function revokePendingPreviews(service: Service, request = fetch, retry = false) {
  const { keys } = pending.parse(await command(service, { action: "poll", retry }, request));
  const results = await Promise.allSettled(
    keys.map(async ({ principalId, keyId }) => {
      await revokeKey(service, principalId, keyId, request);
      return keyId;
    }),
  );
  const ids = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (ids.length) await command(service, { action: "ack", ids }, request);
  if (ids.length !== keys.length) console.warn("Preview key revocations pending. Retrying failed deletes.");
  // Drain a full first-attempt batch even if some deletes have to be retried.
  return keys.length;
}

export function startPreviewRevocations(service: Service, request = fetch) {
  // Keep slow controller retries from blocking the first attempt for a newly removed device.
  const worker = (limit: number, run: () => Promise<number>) => {
    let busy = false;
    return async () => {
      if (busy) return;
      busy = true;
      try {
        let count: number;
        do {
          count = await run();
        } while (count === limit);
      } catch {
        console.warn("Cloud preview revocation failed. Retrying pending keys.");
      } finally {
        busy = false;
      }
    };
  };
  const fresh = worker(32, () => revokePendingPreviews(service, request));
  const retry = worker(8, () => revokePendingPreviews(service, request, true));
  const recover = worker(32, () =>
    recoverPreviews(
      service.controller,
      request,
      (body) => command(service, body, request),
      (principal, key) => revokeKey(service, principal, key, request),
    ),
  );
  return setInterval(() => {
    void fresh();
    void retry();
    void recover();
  }, 1000);
}
