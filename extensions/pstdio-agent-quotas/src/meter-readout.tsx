import { Button } from "@ui-sdk/react/button";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { formatPercent, headlineLimits, providerSeverity, remainingColor } from "./format";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

const ProviderReadout = (props: { provider: ProviderQuotas }) => {
  const { provider } = props;
  const t = useT();
  const { session, weekly } = headlineLimits(provider);
  const observedAt = Date.parse(provider.checkedAt);
  if (provider.status !== "available") {
    return <span data-tone="fg.subtle">{`${provider.short} –`}</span>;
  }
  if (!session && !weekly && provider.limits[0]) {
    const limit = provider.limits[0];
    return (
      <span className="quota-meter-reading">
        <span>{provider.short}</span>
        <span data-tone={remainingColor(limit, observedAt)}>{formatPercent(limit)}</span>
      </span>
    );
  }
  return (
    <span className="quota-meter-reading">
      <span>{provider.short}</span>
      <span data-tone={remainingColor(session, observedAt)}>
        {t("meter.session", "5h {{percent}}", { percent: formatPercent(session) })}
      </span>
      <span data-tone="fg.subtle">·</span>
      <span data-tone={remainingColor(weekly, observedAt)}>
        {t("meter.weekly", "wk {{percent}}", { percent: formatPercent(weekly) })}
      </span>
    </span>
  );
};

const Readout = ({ provider, pending }: { provider?: ProviderQuotas; pending?: boolean }) => {
  const t = useT();
  const severity = provider ? providerSeverity(provider) : "ok";
  return (
    <span className="quota-meter-values">
      {provider ? <ProviderReadout provider={provider} /> : <span>{pending ? "…" : t("meter.none", "Quotas –")}</span>}
      {severity !== "ok" && (
        <AlertTriangle size={12} data-severity={severity} aria-label={t("details.warning", "At risk")} />
      )}
    </span>
  );
};

export const MeterReadout = ({ provider, pending }: { provider?: ProviderQuotas; pending?: boolean }) => {
  const t = useT();
  const [transition, setTransition] = useState<{ current?: ProviderQuotas; outgoing?: ProviderQuotas }>({
    current: provider,
  });
  if (transition.current !== provider) {
    // A refresh of the current harness updates its numbers without replaying the animation.
    setTransition({
      current: provider,
      outgoing: transition.current?.id === provider?.id ? transition.outgoing : transition.current,
    });
  }
  const hint = t("meter.labelEmpty", "Agent quotas. Show details.");
  const outgoing = transition.outgoing;
  return (
    <Button
      className="quota-meter"
      data-variant="ghost"
      data-size="2xs"
      tabIndex={-1}
      aria-label={provider ? `${provider.label} · ${hint}` : hint}
      aria-busy={pending || undefined}
    >
      <span className="quota-meter-grid">
        {/* Reserve the full reading and warning slot so the workbench never repositions adjacent items. */}
        <span className="quota-meter-sizer quota-meter-reading" aria-hidden="true">
          <span className="quota-meter-sizer-name" />
          <span>{t("meter.session", "5h {{percent}}", { percent: "100%" })}</span>
          <span>·</span>
          <span>{t("meter.weekly", "wk {{percent}}", { percent: "100%" })}</span>
          <AlertTriangle size={12} aria-hidden />
        </span>
        {outgoing && (
          <span key={outgoing.id} className="quota-meter-outgoing" aria-hidden="true">
            <Readout provider={outgoing} />
          </span>
        )}
        <span
          key={`current:${provider?.id ?? ""}`}
          className="quota-meter-current"
          data-transition={Boolean(outgoing) || undefined}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) {
              setTransition((state) => ({ ...state, outgoing: undefined }));
            }
          }}
        >
          <Readout provider={provider} pending={pending} />
        </span>
      </span>
    </Button>
  );
};
