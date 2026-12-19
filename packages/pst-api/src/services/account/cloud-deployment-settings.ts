import type { AccountSignInProvider, CloudDeploymentSelection, CloudDeploymentStatus } from "pstdio-api-contracts";
import { z } from "zod";
import { AccountRequestError } from "./account-errors";
import { managerOriginSchema, managerRequest } from "./manager-client";
import type { createNativeLoginRequests } from "./native-login-requests";
import type { createNativeStore, DeviceLogin } from "./native-store";

const hostedManager = "https://base.prompt.studio/accounts";
const signInProviders = z.object({ microsoft: z.boolean() });

export const cloudDeploymentOriginSchema = managerOriginSchema.refine((value) => new URL(value).pathname === "/", {
  message: "Use the HTTPS origin of a Cloud deployment.",
});

export function readManagerOrigin(explicit?: string, deployment?: string | null) {
  const preferred = deployment ? `${deployment}/accounts` : undefined;
  const parsed = managerOriginSchema.safeParse(
    explicit ?? preferred ?? process.env.PSTDIO_ACCOUNT_MANAGER_ORIGIN ?? hostedManager,
  );
  if (!parsed.success)
    throw new AccountRequestError(
      "Use the HTTPS address of an account service, such as https://accounts.example.test.",
    );
  return parsed.data;
}

interface DeploymentSettingsOptions {
  store: ReturnType<typeof createNativeStore>;
  logins: ReturnType<typeof createNativeLoginRequests>;
  readLogin: () => Promise<DeviceLogin | null>;
  refresh: () => Promise<unknown>;
}

export function createCloudDeploymentSettings({ store, logins, readLogin, refresh }: DeploymentSettingsOptions) {
  const status = async (): Promise<CloudDeploymentStatus> => {
    const { deploymentOrigin } = await store.readDeployment();
    const login = await readLogin();
    return {
      deploymentOrigin,
      managerOrigin: readManagerOrigin(undefined, deploymentOrigin),
      activeManagerOrigin: login?.managerOrigin ?? null,
    };
  };

  return {
    status,
    async login(managerOrigin?: string, provider?: AccountSignInProvider) {
      return logins.start(
        managerOrigin === undefined
          ? async () => readManagerOrigin(undefined, (await store.readDeployment()).deploymentOrigin)
          : readManagerOrigin(managerOrigin),
        provider,
      );
    },
    async select(input: CloudDeploymentSelection, signal?: AbortSignal): Promise<CloudDeploymentStatus> {
      const parsed = cloudDeploymentOriginSchema.nullable().safeParse(input.deploymentOrigin);
      if (!parsed.success) throw new AccountRequestError("Enter the HTTPS origin of your Cloud deployment.");
      const next = parsed.data;
      const manager = readManagerOrigin(undefined, next);
      const before = await store.readDeployment();
      const login = await readLogin();
      const switching = Boolean(login && login.managerOrigin !== manager);
      if (switching && input.confirmed !== true)
        throw new AccountRequestError("Confirm that you want to switch Cloud deployments and sign out.");
      if (next === before.deploymentOrigin && !switching) return status();

      // Verify the destination before cancelling sign-in or clearing the current account.
      const probe = await managerRequest(
        manager,
        "/v1/sign-in-providers",
        undefined,
        undefined,
        AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]),
      ).catch(() => undefined);
      if (!signInProviders.safeParse(probe).success)
        throw new AccountRequestError("Could not verify this Cloud deployment. Check its address and try again.");

      return logins.logout(async () => {
        signal?.throwIfAborted();
        const written = await store.selectDeployment(before, next, switching);
        if (!written) throw new AccountRequestError("The Cloud account or deployment changed. Refresh and try again.");
        await refresh();
        if (switching && login) {
          const path = `/v1/devices/${encodeURIComponent(login.deviceId)}/remove`;
          await managerRequest(login.managerOrigin, path, login.token, {}, AbortSignal.timeout(5000)).catch(() => {});
        }
        return status();
      });
    },
  };
}
