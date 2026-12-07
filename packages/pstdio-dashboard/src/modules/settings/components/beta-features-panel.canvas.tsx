import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { receiveSettings } from "@/shared/settings/synced-settings";
import { createWorkbench } from "../../../workbench/model";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../../workbench/shell/settings/settings-module";
import { Workbench } from "../../../workbench/shell/workbench/workbench";
import { createSettingsModule } from "../module";
import { BetaFeaturesContent } from "./beta-features-panel";

const meta = {
  title: "UI V1/Product/Settings/Beta features",
  component: BetaFeaturesContent,
  args: { onChange: () => undefined, onRetry: () => undefined },
} satisfies CanvasMeta<typeof BetaFeaturesContent>;
export default meta;
type Story = CanvasFrame<typeof meta>;
const off = { notifications_enabled: false, machine_tokens_enabled: false };
export const Off: Story = {
  id: "settings-beta-features--off",
  args: { settings: off },
};
export const On: Story = {
  id: "settings-beta-features--on",
  args: { settings: { notifications_enabled: true, machine_tokens_enabled: true } },
};
export const Loading: Story = {
  id: "settings-beta-features--loading",
  args: { settings: undefined },
};
export const Failure: Story = {
  id: "settings-beta-features--failure",
  args: { settings: off, error: "Could not save settings. Try again." },
};
const BetaFeaturesNavigation = () => {
  const [client] = useState(() => {
    const next = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    next.setQueryData(["settings"], null);
    receiveSettings({ max_concurrent_sessions: null, ...off });
    return next;
  });
  const [workbench] = useState(() => {
    const next = createWorkbench();
    next.registerModule(createSettingsModule());
    void next.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "beta-features" });
    return next;
  });
  return (
    <QueryClientProvider client={client}>
      <div style={{ height: "100dvh", width: "100%" }}>
        <Workbench workbench={workbench} />
      </div>
    </QueryClientProvider>
  );
};
export const ExperimentalNavigation: Story = {
  id: "settings-beta-features--experimental-navigation",
  fullscreen: true,
  render: () => <BetaFeaturesNavigation />,
};

export const SharedPendingAndRecovery = () => {
  const [confirmed, setConfirmed] = useState(off);
  const [pending, setPending] = useState<Partial<typeof off>>({});
  const [rejected, setRejected] = useState<boolean | undefined>();
  const [dismissed, setDismissed] = useState(false);
  const [open, setOpen] = useState(true);
  const settings = { ...confirmed, ...pending };
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)", width: "var(--pstdio-space-2xl)" }}
    >
      <p>{settings.notifications_enabled ? "Home · Notifications" : "Home"}</p>
      {open ? (
        <BetaFeaturesContent
          settings={settings}
          pending={pending}
          error={rejected !== undefined && !dismissed ? "Could not change Notifications" : undefined}
          onChange={(patch) => setPending((current) => ({ ...current, ...patch }))}
          onDismiss={() => setDismissed(true)}
          onRetry={() => undefined}
        />
      ) : null}
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
        <SdkButton data-size="sm" onClick={() => setOpen(!open)}>
          {open ? "Close settings" : "Open settings"}
        </SdkButton>
        <SdkButton
          data-size="sm"
          onClick={() => {
            setConfirmed(settings);
            setPending({});
          }}
        >
          Confirm change
        </SdkButton>
        <SdkButton
          data-size="sm"
          disabled={pending.notifications_enabled === undefined}
          onClick={() => {
            setRejected(pending.notifications_enabled);
            setDismissed(false);
            setPending(({ notifications_enabled: _rejected, ...other }) => other);
          }}
        >
          Reject Notifications
        </SdkButton>
      </div>
      {rejected !== undefined ? (
        <section aria-label="System activity" className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <p>Could not change Notifications</p>
          <SdkButton data-size="sm" onClick={() => setOpen(true)}>
            Return to source
          </SdkButton>
          <SdkButton data-size="sm" data-variant="destructive" onClick={() => setRejected(undefined)}>
            Discard draft
          </SdkButton>
        </section>
      ) : null}
    </div>
  );
};
