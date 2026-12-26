import type { AccountSignInProvider } from "@pstdio/sdk/extensions";
import type { CloudClient } from "./cloud-context";

type Selection = Awaited<ReturnType<CloudClient["account"]["deployment"]>>;

export function signInProviders(selection: Selection): AccountSignInProvider[] | undefined {
  if (selection.activeManagerOrigin) return undefined;
  if (!("signInProviders" in selection)) return ["google", "microsoft"];
  const providers = selection.signInProviders;
  if (!Array.isArray(providers)) return [];
  return providers.filter((id) => id === "google" || id === "microsoft" || id === "github");
}

export async function openSignIn(client: CloudClient, provider: AccountSignInProvider) {
  const login = await client.account.login(undefined, provider);
  try {
    await client.navigation.open({ kind: "href", href: login.url });
  } catch (cause) {
    await client.account.cancelLogin(login.id).catch(() => {});
    throw cause;
  }
}
