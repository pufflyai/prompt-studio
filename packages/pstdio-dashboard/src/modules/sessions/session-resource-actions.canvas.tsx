import { ResourceActionMenu } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";

export default {
  title: "UI V1/Product/Sessions/Session actions",
  description: "Copy a saved session reference to share with another agent.",
};

export const CopySessionId = () => {
  const [copied, setCopied] = useState("");
  const sessionId = "019a6810-f835-7000-8000-000000000001";
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
      <ResourceActionMenu
        actions={[
          { key: "copy", label: "Copy session ID", onClick: () => setCopied(sessionId) },
          { key: "rename", label: "Rename session", onClick: () => {} },
          { key: "archive", label: "Archive session", onClick: () => {} },
          { key: "delete", label: "Delete session", onClick: () => {}, separatorBefore: true },
        ]}
      >
        <SdkButton data-variant="ghost">Failed session</SdkButton>
      </ResourceActionMenu>
      {copied && <p>Session ID copied: {copied}</p>}
    </div>
  );
};
