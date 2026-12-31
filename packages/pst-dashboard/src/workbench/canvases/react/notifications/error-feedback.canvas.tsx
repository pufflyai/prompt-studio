import { Box, Button, HStack, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useRef, useState } from "react";
import { createWorkbench } from "../../../model/index";
import { getWorkbenchOperations } from "../../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../../model/workbench-queries";
import { WorkbenchActionErrors } from "../../../shell/notifications/action-errors";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../../shell/workbench/workbench";
import { WorkbenchStatusBar } from "../../../shell/workbench/workbench-panels";
import { frame, variants } from "../../example-frame";
import * as DesktopUpdateProgressExamples from "./desktop-update-progress.examples";
import * as ExtensionCommandProgressExamples from "./extension-command-progress.examples";

const ErrorFeedback = (props: {
  errorCount?: number;
  longMessages?: boolean;
  statusHidden?: boolean;
  showLocalFailure?: boolean;
  detached?: boolean;
}) => {
  const { errorCount = 0, longMessages = false, statusHidden = false, showLocalFailure = false, detached } = props;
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
    <Box flex="1" position="relative">
      <HStack flexWrap="wrap">
        <Button
          size="sm"
          onClick={() =>
            workbench.notifications.captureActionError(
              "Save",
              "example-view",
            )(new Error("Choose a writable folder and save again."))
          }
        >
          Save file
        </Button>
        <Button
          size="sm"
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
        </Button>
        <Button
          size="sm"
          onClick={() => workbench.notifications.show({ id: "update", level: "info", title: "Update ready" })}
        >
          Report system information
        </Button>
        <Button
          size="sm"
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
        </Button>
        <Button
          size="sm"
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
        </Button>
        <Button size="sm" onClick={() => finishOperation.current?.()}>
          Finish operation
        </Button>
        <Button size="sm" onClick={() => workbench.notifications.dismiss("extension-crash")}>
          Recover system
        </Button>
      </HStack>
      <WorkbenchActionErrors workbench={workbench} target="example-view" />
    </Box>
  );
  if (statusHidden || detached) {
    return (
      <WorkbenchThemeProvider>
        <Box h="100dvh">
          <Workbench workbench={workbench} titleBar={controls} singleTab={detached ? { region: "main" } : undefined} />
        </Box>
      </WorkbenchThemeProvider>
    );
  }
  return (
    <WorkbenchThemeProvider>
      <Stack h={errorCount ? "100dvh" : "320px"} minW="0" gap="md" p="md">
        {controls}
        <WorkbenchStatusBar workbench={workbench} />
      </Stack>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  component: ErrorFeedback,
  description:
    "Local failures stay near their action without moving content. System activity appears only while notices exist. Move and align it like other status widgets, open its details, then dismiss the last notice to hide it.",
  fullscreen: true,
} satisfies CanvasMeta<typeof ErrorFeedback>;

type Story = CanvasFrame<typeof meta>;
const SystemAndActionErrorsState: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--system-and-action-errors",
};
const TwelveSystemErrorsState: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--twelve-system-errors",
  args: { errorCount: 12 },
};
const RecoveryActions: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--recovery-actions",
  args: { errorCount: 1, showLocalFailure: true },
};
const LongSystemErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--long-system-errors",
  args: { errorCount: 12, longMessages: true },
};
const HundredSystemErrors: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--hundred-system-errors",
  args: { errorCount: 100 },
};
const HiddenStatusBarState: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--hidden-status-bar",
  args: { statusHidden: true },
};
const DetachedTabState: Story = {
  id: "pstdio-workbench-reference-core-api-error-feedback--detached-tab",
  args: { detached: true },
};

export default { title: "Product/Workbench/Feedback" };

export const TwelveSystemErrors = {
  name: "Error feedback",
  fullscreen: true,
  ...variants(meta, {
    "Twelve system errors": TwelveSystemErrorsState,
    "Recovery actions": RecoveryActions,
    "Long system errors": LongSystemErrors,
    "Hundred system errors": HundredSystemErrors,
  }),
};

export const SystemAndActionErrors = {
  name: "System and action errors",
  fullscreen: true,
  ...frame(meta, SystemAndActionErrorsState),
};

export const HiddenStatusBar = { name: "Hidden status bar", fullscreen: true, ...frame(meta, HiddenStatusBarState) };

export const DetachedTab = { name: "Detached tab", fullscreen: true, ...frame(meta, DetachedTabState) };

export const DesktopUpdateProgress = {
  name: "Desktop updates",
  ...frame(DesktopUpdateProgressExamples.default, DesktopUpdateProgressExamples.DesktopUpdateProgress),
};

export const PublicationProgress = {
  name: "Publishing progress",
  ...frame(ExtensionCommandProgressExamples.default, ExtensionCommandProgressExamples.PublicationProgress),
};
