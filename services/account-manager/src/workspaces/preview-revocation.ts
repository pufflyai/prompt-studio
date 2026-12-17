import { z } from "zod";
import { DeviceAccessDenied } from "../renewal-errors";
import type { ControllerOptions } from "./controller";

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

export async function revokePendingPreviews(service: Service, request = fetch) {
  const { keys } = pending.parse(await command(service, { action: "poll" }, request));
  const results = await Promise.allSettled(
    keys.map(async ({ principalId, keyId }) => {
      await revokeKey(service, principalId, keyId, request);
      return keyId;
    }),
  );
  const ids = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (ids.length) await command(service, { action: "ack", ids }, request);
  if (ids.length !== keys.length) throw new Error("Preview key revocations pending");
  return ids.length;
}

export function startPreviewRevocations(service: Service, request = fetch) {
  let busy = false;
  return setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      while ((await revokePendingPreviews(service, request)) === 32) {
        // Drain full batches without waiting another tick.
      }
    } catch {
      console.warn("Cloud preview revocation failed. Retrying pending keys.");
    } finally {
      busy = false;
    }
  }, 1000);
}
