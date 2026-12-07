import { PstdioConnectionError } from "@pstdio/sdk/client";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";

const CatalogConnectionRecovery = () => {
  const [backend] = useState(() => ({ available: false, failure: new PstdioConnectionError("Dropped response") }));
  const [attempts, setAttempts] = useState(0);
  const [active, setActive] = useState(true);
  const [queries] = useState(() => createScopedQueryClient({ runtimeId: "canvas", extensionId: "catalog" }));
  const query = queries.query({
    id: "extensions",
    read: () => {
      setAttempts((count) => count + 1);
      if (!backend.available) throw backend.failure;
      return "Loaded extensions";
    },
  });
  const snapshot = useScopedQuery(query, active);
  useEffect(() => () => queries.dispose(), [queries]);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
      <p>Read attempts {attempts}</p>
      <SdkButton
        onClick={() => {
          backend.available = true;
        }}
      >
        Restore response
      </SdkButton>
      <SdkButton onClick={() => setActive(!active)}>{active ? "Hide page" : "Show page"}</SdkButton>
      {active ? (
        <>
          {snapshot.error ? <AlertMessage status="error">{snapshot.error.message}</AlertMessage> : null}
          {snapshot.loading ? <p>Loading extensions</p> : null}
          {snapshot.data ? <p>{snapshot.data}</p> : null}
        </>
      ) : null}
    </div>
  );
};

export default {
  title: "UI V1/Product/Settings/Extensions/Connection recovery",
  component: CatalogConnectionRecovery,
  description:
    "Displayed catalog reads recover quietly. Hiding the page stops its retries; imperative query errors still settle normally.",
};
export const InitialConnectionFailure = {};
