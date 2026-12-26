import type { AccountSignInProvider, CloudDeploymentSelection, CloudDeploymentStatus } from "pst-api-contracts";

import { AccountRequestError } from "./account-errors";
import { managerOriginSchema, managerRequest, readSignInProviders } from "./manager-client";
import type { createNativeLoginRequests } from "./native-login-requests";
import type { createNativeStore, DeviceLogin } from "./native-store";

const hostedManager = "https://base.prompt.studio/accounts";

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
  // Status events and login target resolution need only local preferences.
  const selectedManager = async () => readManagerOrigin(undefined, (await store.readDeployment()).deploymentOrigin);
  const status = async (verified?: {
    manager: string;
    providers: AccountSignInProvider[];
  }): Promise<CloudDeploymentStatus> => {
    const { deploymentOrigin } = await store.readDeployment();
    const login = await readLogin();
    const managerOrigin = readManagerOrigin(undefined, deploymentOrigin);
    // Reading the active deployment must work offline. Signing out refreshes discovery.
    let signInProviders: AccountSignInProvider[] | undefined;
    if (!login)
      signInProviders =
        verified?.manager === managerOrigin
          ? verified.providers
          : await readSignInProviders(managerOrigin)
              .then((value) => value.providers)
              .catch(() => []);
    return {
      deploymentOrigin,
      managerOrigin,
      signInProviders,
      activeManagerOrigin: login?.managerOrigin ?? null,
    };
  };

  return {
    status,
    selectedManager,
    async login(managerOrigin?: string, provider?: AccountSignInProvider) {
      return logins.start(managerOrigin === undefined ? selectedManager : readManagerOrigin(managerOrigin), provider);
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
      const providers = await readSignInProviders(manager, signal, false)
        .then((value) => value.providers)
        .catch(() => undefined);
      if (!providers?.length)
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
        return status({ manager, providers });
      });
    },
  };
}
