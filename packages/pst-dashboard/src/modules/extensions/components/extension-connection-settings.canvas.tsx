import { Stack } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import type { ExtensionConnectionRecord } from "@pstdio/sdk/api";
import { useState } from "react";
import { ConnectionCredentialSettings } from "./connection-credential-settings";
import { ExtensionOAuthConnectionControls } from "./extension-oauth-connection-controls";

export default {
  title: "Product/Settings/Extensions/Connections",
  component: ConnectionCredentialSettings,
} satisfies CanvasMeta<typeof ConnectionCredentialSettings>;

type Check = ExtensionConnectionRecord["lastCheck"];
const result = (ok: boolean, status: number | null): Check => ({
  ok,
  status,
  error: null,
  checkedAt: "2026-08-26T08:00:00.000Z",
});
const pause = () => new Promise((resolve) => setTimeout(resolve, 600));

const Service = (props: { label: string; baseUrl?: string; connected?: boolean; check?: Check }) => {
  const { label, baseUrl, connected = false, check = null } = props;
  const [url, setUrl] = useState(connected ? (baseUrl ?? "https://control.example.test") : undefined);
  const [lastCheck, setLastCheck] = useState(check);
  const [phase, setPhase] = useState<string>();
  const [refuse, setRefuse] = useState(false);
  return (
    <ConnectionCredentialSettings
      label={label}
      definition={{
        id: `pstdio.remote.connection.${label}`,
        localId: label,
        extensionId: "pstdio.remote",
        label,
        authType: "bearer",
        supportsCheck: true,
        baseUrl,
      }}
      configured={url ? { baseUrl: url, configured: true, lastCheck } : undefined}
      savedSignIns={
        url
          ? [{ extensionId: "pstdio.remote", connectionId: label, origin: new URL(url).origin, signInScope: "shared" }]
          : []
      }
      actions={{
        busy: Boolean(phase),
        phase,
        run: async (change) => {
          setPhase(change.action);
          await pause();
          if (change.action === "configure") {
            setUrl(change.baseUrl);
            setLastCheck(null);
            // Enter "wrong" to see a refused credential.
            setRefuse(change.secret === "wrong");
          }
          if (change.action === "check") setLastCheck(refuse ? result(false, 401) : result(true, 200));
          if (change.action === "disconnect" || change.action === "revoke") setUrl(undefined);
          setPhase(undefined);
        },
      }}
    />
  );
};

export const Connections = () => {
  const [connected, setConnected] = useState(false);
  return (
    <Stack gap="0">
      <Service label="Reports" baseUrl="https://reports.example.test" />
      <Service label="Control plane" />
      <Service label="Analytics" baseUrl="https://analytics.example.test" connected check={result(true, 200)} />
      <Service label="Billing" baseUrl="https://billing.example.test" connected check={result(false, 401)} />
      <Service label="Warehouse" baseUrl="https://warehouse.example.test" connected check={result(false, null)} />
      <ExtensionOAuthConnectionControls
        label="Issues"
        status={connected ? "connected" : "disconnected"}
        onConnect={() => setConnected(true)}
        onDisconnect={() => setConnected(false)}
      />
    </Stack>
  );
};
