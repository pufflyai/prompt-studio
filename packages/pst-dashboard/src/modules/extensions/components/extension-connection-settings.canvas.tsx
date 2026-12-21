import { Stack } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ConnectionCredentialSettings } from "./connection-credential-settings";
import { ExtensionOAuthConnectionControls } from "./extension-oauth-connection-controls";

export default {
  title: "Product/Settings/Extensions/Connections",
  component: ConnectionCredentialSettings,
} satisfies CanvasMeta<typeof ConnectionCredentialSettings>;

const definition = {
  id: "pstdio.remote.connection.control-plane",
  localId: "control-plane",
  extensionId: "pstdio.remote",
  label: "Control plane",
  authType: "bearer",
  supportsCheck: true,
} as const;

export const Connections = () => {
  const [url, setUrl] = useState<string | undefined>("https://control.example.test");
  const [checked, setChecked] = useState(false);
  const [connected, setConnected] = useState(false);
  return (
    <Stack gap="2xl">
      <ConnectionCredentialSettings
        definition={definition}
        label={definition.label}
        configured={
          url
            ? {
                baseUrl: url,
                configured: true,
                lastCheck: checked
                  ? { ok: true, status: 200, error: null, checkedAt: "2026-08-26T08:00:00.000Z" }
                  : null,
              }
            : undefined
        }
        actions={{
          busy: false,
          phase: undefined,
          run: async (change) => {
            setChecked(change.action === "check");
            if (change.action === "configure") setUrl(change.baseUrl);
            if (change.action === "disconnect") setUrl(undefined);
          },
        }}
      />
      <ExtensionOAuthConnectionControls
        label="Reports"
        status={connected ? "connected" : "disconnected"}
        onConnect={() => setConnected(true)}
        onDisconnect={() => setConnected(false)}
      />
    </Stack>
  );
};
