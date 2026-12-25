import type { AgentSessionServices } from "@earendil-works/pi-coding-agent";
import {
  chooseHarnessAuthentication,
  type HarnessAuthentication,
  type HarnessAuthenticationChannel,
  type HarnessAuthenticationInput,
} from "@pstdio/sdk/extensions";

type Accounts = Pick<AgentSessionServices, "modelRuntime">;

export const getPiAccountState = async (accounts: Accounts, model?: string) => {
  const { modelRuntime } = accounts;
  const ids = new Set([
    ...modelRuntime.getProviders().map((provider) => provider.id),
    ...(await modelRuntime.listCredentials()).map((credential) => credential.providerId),
  ]);
  const providers = [...ids].map((id) => {
    const auth = modelRuntime.getProviderAuthStatus(id);
    const provider = modelRuntime.getProvider(id);
    const methods: HarnessAuthentication["providers"][number]["methods"] = [];
    if (provider?.auth.oauth) methods.push({ id: "oauth", label: provider.auth.oauth.name, kind: "oauth" });
    if (provider?.auth.apiKey) methods.push({ id: "api_key", label: provider.auth.apiKey.name, kind: "api_key" });
    return {
      id,
      label: provider?.name ?? id,
      status: auth.configured ? ("signed_in" as const) : ("signed_out" as const),
      canLogout: auth.source === "stored",
      methods,
    };
  });
  const provider = model?.split("/")[0] ?? providers.find((provider) => provider.status === "signed_in")?.id;
  return {
    provider,
    status: provider ? (providers.find((item) => item.id === provider)?.status ?? "unknown") : "signed_out",
    providers,
  } satisfies HarnessAuthentication;
};

export const authenticatePiAccount = async (
  accounts: Accounts,
  input: HarnessAuthenticationInput,
  channel: HarnessAuthenticationChannel,
) => {
  const { modelRuntime } = accounts;
  const choice = await chooseHarnessAuthentication(await getPiAccountState(accounts, input.model), input, channel);
  if (!choice) return;
  channel.signal.throwIfAborted();
  if (input.action === "logout") return modelRuntime.logout(choice.provider, { signal: channel.signal });
  await modelRuntime.login(choice.provider, choice.method === "api_key" ? "api_key" : "oauth", {
    signal: channel.signal,
    prompt: async (prompt) => {
      if (prompt.type === "select")
        return channel.request({ type: "select", title: prompt.message, options: [...prompt.options] });
      const value = await channel.request({
        type: "input",
        title: prompt.message,
        placeholder: prompt.placeholder,
        secret: true,
      });
      channel.signal.throwIfAborted();
      if (choice.method !== "api_key") return value;
      if (!value.trim()) throw new Error("Enter an API key.");
      return value.trim();
    },
    notify: (info) => {
      if (info.type === "auth_url") void channel.emit({ type: "browser", url: info.url, message: info.instructions });
      else if (info.type === "device_code")
        void channel.emit({ type: "browser", url: info.verificationUri, message: `Enter code: ${info.userCode}` });
      else void channel.emit({ type: "message", message: info.message });
    },
  });
};
