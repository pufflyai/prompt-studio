import { z } from "zod";
import type { createNativeManagerCall } from "./native-manager-call";
import { type DeviceLogin, matchesDeviceLogin } from "./native-store";
import type { createProjectCopyStore } from "./project-copy-store";

const renewal = z.object({ token: z.string().min(1), expiresAt: z.iso.datetime() });

// Capture the caller before any extension code runs. Never reuse an earlier renewal as a decision.
export const createProjectParticipant =
  (input: {
    readLogin: () => Promise<DeviceLogin | null>;
    copies: Pick<ReturnType<typeof createProjectCopyStore>, "teamAdmissions">;
    call: ReturnType<typeof createNativeManagerCall>;
  }) =>
  (projectId: string) => {
    const pinned = input.readLogin().catch(() => null);
    return async (signal?: AbortSignal) => {
      const login = await pinned;
      if (!login) return null;
      try {
        signal?.throwIfAborted();
        const admission = (await input.copies.teamAdmissions(login)).find(
          (row) => row.projectId === projectId && !row.revoked,
        );
        if (!admission || !matchesDeviceLogin(await input.readLogin(), login)) return null;
        const { accountId, grantId } = admission;
        const reply = await input.call(
          "/v1/environment-access",
          { accountId, workbenchId: projectId, grantId },
          login.token,
          signal,
          login,
          true,
        );
        const { expiresAt } = renewal.parse(reply);
        if (!matchesDeviceLogin(await input.readLogin(), login) || Date.parse(expiresAt) <= Date.now()) return null;
        signal?.throwIfAborted();
        return { personId: login.accountId, deviceId: login.deviceId };
      } catch {
        signal?.throwIfAborted();
        return null;
      }
    };
  };
