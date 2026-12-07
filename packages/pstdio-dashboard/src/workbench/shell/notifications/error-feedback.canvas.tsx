import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useRef, useState } from "react";
import { createWorkbench } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";
import { WorkbenchStatusBar } from "../workbench/workbench-panels";
import { WorkbenchActionErrors } from "./action-errors";

const ErrorFeedback = (props: {
  errorCount?: number;
  longMessages?: boolean;
  statusHidden?: boolean;
  showLocalFailure?: boolean;
}) => {
  const { errorCount = 0, longMessages = false, statusHidden = false, showLocalFailure = false } = props;
  const finishOperation = useRef<() => void>(undefined);
  const [workbench] = useState(() => {
    const workbench = createWorkbench();
    if (statusHidden) {
      workbench.modes.registerMode({ id: "hidden-status", chrome: { status: false }, activate: () => undefined });
      workbench.modes.setActiveMode("hidden-status");
    }
    for (const [id, title] of [
      ["first-tool", "First tool"],
      ["second-tool", "Second tool"],
    ] as const) {
      workbench.views.registerView({ id, title, body: { kind: "react", render: () => <span>{title}</span> } });
      workbench.statusBar.registerItem({ id, viewId: id, slot: "leading" });
    }
    workbench.commands.registerCommand(
      { id: "restart-service", label: "Restart service" },
      {
        execute: () => {
          throw new Error("The service could not be restarted. Try again when the connection recovers.");
        },
      },
    );
    for (let index = 0; index < errorCount; index++) {
      workbench.notifications.show({
        id: `system-error-${index}`,
        level: "error",
        title: `System error ${index + 1}${longMessages ? `: ${"extension-process-".repeat(12)}` : ""}`,
        message: longMessages
          ? `Unable to load /${"long-unbroken-resource-name".repeat(30)}.\n${"The service is unavailable. ".repeat(8)}`
          : "The extension process stopped unexpectedly. Restart it to recover.",
        actions: longMessages
          ? [{ title: `Restart ${"unbroken-service-name".repeat(8)}`, commandId: "restart-service" }]
          : [{ title: "Restart service", commandId: "restart-service" }],
      });
    }
    if (showLocalFailure)
      workbench.notifications.captureActionError(
        "Save",
        "example-view",
      )(new Error("Choose a writable folder and save again."));
    return workbench;
  });
  const controls = (
    <div style={{ flex: "1", position: "relative" }}>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flexWrap: "wrap" }}>
        <SdkButton
          data-size="sm"
          onClick={() =>
            workbench.notifications.captureActionError(
              "Save",
              "example-view",
            )(new Error("Choose a writable folder and save again."))
          }
        >
          Save file
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() =>
            workbench.notifications.show({
              id: "extension-crash",
              level: "error",
              title: "Extension stopped",
              message: "The extension process stopped unexpectedly.",
            })
          }
        >
          Report system error
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() => workbench.notifications.show({ id: "update", level: "info", title: "Update ready" })}
        >
          Report system information
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() => {
            const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
            const attempt = operations.submit({
              domain: "extension.inventory",
              subjects: ["notes"],
              title: "Upgrading",
              draft: { extension: "Notes" },
              classify: () => "rejected",
              write: async () => {
                throw new Error("The extension registry is unavailable.");
              },
            });
            void attempt.result.catch(() => {});
          }}
        >
          Report failed upgrade
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() => {
            if (finishOperation.current) return;
            const result = Promise.withResolvers<void>();
            finishOperation.current = () => {
              finishOperation.current = undefined;
              result.resolve();
            };
            const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
            void operations.submit({
              domain: "canvas.example",
              subjects: ["report"],
              title: "Publish report",
              showPending: true,
              write: () => result.promise,
            }).result;
          }}
        >
          Start operation
        </SdkButton>
        <SdkButton data-size="sm" onClick={() => finishOperation.current?.()}>
          Finish operation
        </SdkButton>
        <SdkButton data-size="sm" onClick={() => workbench.notifications.dismiss("extension-crash")}>
          Recover system
        </SdkButton>
      </div>
      <WorkbenchActionErrors workbench={workbench} target="example-view" />
    </div>
  );
  if (statusHidden) {
    return (
      <WorkbenchThemeProvider>
        <div style={{ height: "100dvh" }}>
          <Workbench workbench={workbench} titleBar={controls} />
        </div>
      </WorkbenchThemeProvider>
    );
  }
  return (
    <WorkbenchThemeProvider>
      <div
        className="dashboard-stack"
        style={{
          gap: "var(--pstdio-space-xl)",
          height: errorCount ? "100dvh" : "320px",
          minWidth: 0,
          padding: "var(--pstdio-space-xl)",
        }}
      >
        {controls}
        <WorkbenchStatusBar workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Feedback/Error feedback",
  component: ErrorFeedback,
  description:
    "Local failures stay near their action without moving content. System activity appears only while notices exist. Move and align it like other status widgets, open its details, then dismiss the last notice to hide it.",
  fullscreen: true,
} satisfies CanvasMeta<typeof ErrorFeedback>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SystemAndActionErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--system-and-action-errors",
};
export const TwelveSystemErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--twelve-system-errors",
  args: { errorCount: 12 },
};
export const RecoveryActions: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--recovery-actions",
  args: { errorCount: 1, showLocalFailure: true },
};
export const LongSystemErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--long-system-errors",
  args: { errorCount: 12, longMessages: true },
};
export const HundredSystemErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--hundred-system-errors",
  args: { errorCount: 100 },
};
export const HiddenStatusBar: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--hidden-status-bar",
  args: { statusHidden: true },
};
