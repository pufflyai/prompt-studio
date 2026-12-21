import type { CanvasMeta } from "@pstdio/canvas";
import type { ExtensionOAuthStatus } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { ExtensionOAuthConnectionControls } from "./extension-oauth-connection-controls";

export default {
  title: "Product/Settings/Extensions/Browser sign-in",
  component: ExtensionOAuthConnectionControls,
} satisfies CanvasMeta<typeof ExtensionOAuthConnectionControls>;

export const BrowserSignIn = () => {
  const [status, setStatus] = useState<ExtensionOAuthStatus["status"]>("disconnected");
  const [device, setDevice] = useState(true);
  const [scenario, setScenario] = useState("current");
  const showPrompt = status === "authorizing" && scenario !== "replaced";
  return (
    <>
      <label>
        Provider state{" "}
        <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
          <option value="disconnected">Disconnected</option>
          <option value="authorizing">Authorizing</option>
          <option value="connected">Connected</option>
          <option value="reconnect_required">Reconnect required</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={device} onChange={(event) => setDevice(event.target.checked)} /> Device code
      </label>
      <label>
        Sign-in attempt{" "}
        <select value={scenario} onChange={(event) => setScenario(event.target.value)}>
          <option value="current">Current</option>
          <option value="replaced">Replaced in another tab</option>
          <option value="failed">Cancellation failed</option>
        </select>
      </label>
      <ExtensionOAuthConnectionControls
        error={showPrompt && scenario === "failed" ? <span role="alert">Could not cancel sign-in.</span> : undefined}
        setupUrl={device ? "https://github.com/apps/prompt-studio-connect/installations/new" : undefined}
        label={device ? "GitHub" : "Upsales"}
        userCode={device && showPrompt ? "ABCD-EFGH" : undefined}
        status={status}
        authorizationUrl={showPrompt ? "#browser-sign-in" : undefined}
        onConnect={() => setStatus("authorizing")}
        onDisconnect={() => setStatus("disconnected")}
      />
    </>
  );
};
