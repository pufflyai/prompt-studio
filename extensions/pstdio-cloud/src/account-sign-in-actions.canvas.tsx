import { Text } from "@chakra-ui/react";
import type { AccountSignInProvider } from "@pstdio/sdk/extensions";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useState } from "react";
import { AccountSignInActions, AccountSignInNotice } from "./account-sign-in-actions";
import { CloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";
import type { cloudCommands } from "./project-state";

const client = createWebviewClient<typeof cloudCommands>({
  extensionId: "pstdio.pstdio-cloud",
  call: async () => {
    throw new Error("Canvas has no Cloud service");
  },
  onEvent: () => () => {},
});

export default { title: "Extensions/Prompt Studio Cloud/Account sign-in" };

export const AccountSignIn = () => {
  const [provider, setProvider] = useState<AccountSignInProvider>();
  const [failed, setFailed] = useState(false);
  return (
    <CloudContext value={{ client, t: (key, fallback = key) => fallback }}>
      <SimpleCard>
        <SimpleCardBody>
          <div
            style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)", position: "relative" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <CloudIcon name="user-round" />
              <Text textStyle="label/M/medium">Account</Text>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--pstdio-space-md, 0.5rem)",
                justifyContent: "space-between",
                flexWrap: "wrap",
              }}
            >
              <p>{provider ? "Waiting for sign-in…" : "Not signed in"}</p>
              <AccountSignInActions
                pending={!!provider}
                signIn={(selected) => {
                  setFailed(false);
                  setProvider(selected);
                }}
                cancel={() => {
                  setProvider(undefined);
                  setFailed(true);
                }}
              />
            </div>
            <AccountSignInNotice attempt={failed ? { id: "cancelled", status: "failed" } : undefined} />
          </div>
        </SimpleCardBody>
      </SimpleCard>
    </CloudContext>
  );
};
