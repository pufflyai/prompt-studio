import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ProgressButton } from "@pstdio/ui";
import { useState } from "react";
import { DesktopLifecycleView } from "./desktop-lifecycle-app";

const RecoveryActionFeedback = () => {
  const [current, setCurrent] = useState<ReturnType<typeof Promise.withResolvers<void>>>();

  return (
    <div className="pstdio-stack" style={{ minHeight: "20rem" }}>
      <ProgressButton
        variant="outline"
        style={{ alignSelf: "center" }}
        disabled={!current}
        onClick={() => current?.reject()}
      >
        Fail pending retry
      </ProgressButton>
      <DesktopLifecycleView
        state={{
          kind: "recovery",
          error: {
            code: "pglite_recovery_failure",
            message: "Prompt Studio could not open its database safely.",
            actions: ["retry", "open_logs", "quit"],
          },
        }}
        actions={{
          copyDiagnostics: async () => {},
          openLogs: async () => {},
          quitApp: async () => {},
          retryRuntime() {
            const result = Promise.withResolvers<void>();
            setCurrent(result);
            return result.promise.finally(() => setCurrent(undefined));
          },
        }}
      />
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Desktop/Recovery action feedback",
  component: RecoveryActionFeedback,
} satisfies CanvasMeta<typeof RecoveryActionFeedback>;
export default meta;

export const DesktopRecoveryActions: CanvasFrame<typeof meta> = {
  id: "desktop-recovery-actions--pending",
};
