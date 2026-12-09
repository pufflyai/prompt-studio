import type { AccountSignInProvider, CloudPreferencesUpdate } from "pstdio-api-contracts";
import { z } from "zod";
import { AccountRequestError } from "./account-errors";
import { managerOriginSchema } from "./manager-client";
import type { createNativeLoginRequests } from "./native-login-requests";
import { createNativeLogout } from "./native-logout";
import type { createNativeStore, DeviceLogin } from "./native-store";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

const hostedManager = "https://base.prompt.studio/accounts";
const storedPreferences = z.strictObject({
  enabled: z.boolean().optional(),
  managerOrigin: managerOriginSchema.nullable().optional(),
});

const readManagerOrigin = (origin?: string) => {
  const parsed = managerOriginSchema.safeParse(origin ?? process.env.PSTDIO_ACCOUNT_MANAGER_ORIGIN ?? hostedManager);
  if (!parsed.success)
    throw new AccountRequestError(
      "Use the https address of an account service, such as https://accounts.example.test.",
    );
  return parsed.data;
};

export const createAccountCloudPreferences = (input: {
  file: string;
  store: ReturnType<typeof createNativeStore>;
  getEnvironment(): Promise<{ environmentId: string }>;
  storedLogin(deviceId?: string): Promise<DeviceLogin | null>;
  logins: Pick<ReturnType<typeof createNativeLoginRequests>, "logout" | "start">;
  refresh(): Promise<void>;
  changed(): void;
}) => {
  const path = `${input.file}.cloud-preferences.json`;
  const devicePreferences = z.record(z.string(), storedPreferences);
  const readAll = () => readPrivateFile(path, devicePreferences, {});
  const deviceId = async () => (await input.getEnvironment()).environmentId;
  const stored = async (id: string) => (await readAll())[id] ?? {};
  const update = async (patch: CloudPreferencesUpdate) => {
    const id = await deviceId();
    await serializeNativeWrite(path, async () => {
      const current = await readAll();
      const next = storedPreferences.parse({ ...current[id], ...patch });
      await writePrivateFile(path, { ...current, [id]: next });
    });
  };

  let requests = new AbortController();
  const paused = async (id?: string) => (await stored(id ?? (await deviceId()))).enabled === false;
  const readLogin = async (id?: string) => {
    id ??= await deviceId();
    return (await paused(id)) ? null : input.storedLogin(id);
  };
  const keepPending = async (id?: string) => {
    const currentId = id ?? (await deviceId());
    return (await paused(currentId)) && Boolean(await input.storedLogin(currentId));
  };
  const current = async () => {
    const login = await readLogin();
    if (!login) throw new AccountRequestError("Log in first with pst login");
    return login;
  };
  const configuredOrigin = (origin?: string) => origin ?? process.env.PSTDIO_ACCOUNT_MANAGER_ORIGIN ?? hostedManager;
  const read = async () => {
    const environmentId = await deviceId();
    const saved = await stored(environmentId);
    const login = await input.storedLogin(environmentId);
    const origin = configuredOrigin(
      saved.managerOrigin === null ? undefined : (saved.managerOrigin ?? login?.managerOrigin),
    );
    const parsed = managerOriginSchema.safeParse(origin);
    return {
      enabled: saved.enabled ?? Boolean(login || (await input.store.signInRequired(environmentId))),
      managerOrigin: parsed.success ? parsed.data : "",
      ...(!parsed.success && { managerOriginInvalid: true }),
    };
  };
  return {
    readLogin,
    current,
    cloudSignal: () => requests.signal,
    paused,
    keepPending,
    cloudPreferences: read,
    logout: createNativeLogout({ ...input, readLogin: input.storedLogin }),
    async updateCloudPreferences(patch: CloudPreferencesUpdate) {
      if (patch.enabled === false) {
        await input.logins.logout(async () => {
          await update(patch);
          requests.abort();
          requests = new AbortController();
          await input.refresh();
        });
      } else {
        await update(patch);
        if (patch.enabled) void input.refresh();
        input.changed();
      }
      return read();
    },
    async login(managerOrigin?: string, provider?: AccountSignInProvider) {
      const origin = readManagerOrigin(managerOrigin ?? (await read()).managerOrigin);
      return input.logins.start(origin, provider, () => update({ enabled: true }));
    },
  };
};
