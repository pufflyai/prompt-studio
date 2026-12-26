import type { AccountSignInProvider } from "@pstdio/sdk/extensions";
import type { CloudClient } from "./cloud-context";

// The pinned SDK predates GitHub. Only an explicit host capability enables it.
export type CloudProvider = AccountSignInProvider | "github";
type Selection = Awaited<ReturnType<CloudClient["account"]["deployment"]>>;
export function signInProviders(selection: Selection): CloudProvider[] | undefined {
  if (selection.activeManagerOrigin) return undefined;
  if (!("signInProviders" in selection)) return ["google", "microsoft"];
  const providers = selection.signInProviders;
  if (!Array.isArray(providers)) return [];
  return providers.filter((id): id is CloudProvider => id === "google" || id === "microsoft" || id === "github");
}

export async function openSignIn(client: CloudClient, provider: CloudProvider, updateMessage: string) {
  const login = await client.account.login(undefined, provider as AccountSignInProvider);
  try {
    if ((new URL(login.url).searchParams.get("provider") ?? "google") !== provider) throw new Error(updateMessage);
    await client.navigation.open({ kind: "href", href: login.url });
  } catch (cause) {
    await client.account.cancelLogin(login.id).catch(() => {});
    throw cause;
  }
}
