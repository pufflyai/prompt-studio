import { Box, Button, Grid, HStack, Text } from "@chakra-ui/react";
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
    return (
      <Text textStyle="mono/XS" color="fg.subtle" whiteSpace="nowrap">
        {`${provider.short} –`}
      </Text>
    );
  }
  if (!session && !weekly && provider.limits[0]) {
    const limit = provider.limits[0];
    return (
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)", whiteSpace: "nowrap" }}>
        <Text textStyle="mono/XS">{provider.short}</Text>
        <Text textStyle="mono/XS" color={remainingColor(limit, observedAt)}>
          {formatPercent(limit)}
        </Text>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)", whiteSpace: "nowrap" }}>
      <Text textStyle="mono/XS">{provider.short}</Text>
      <Text textStyle="mono/XS" color={remainingColor(session, observedAt)}>
        {t("meter.session", "5h {{percent}}", { percent: formatPercent(session) })}
      </Text>
      <Text textStyle="mono/XS" color="fg.subtle">
        ·
      </Text>
      <Text textStyle="mono/XS" color={remainingColor(weekly, observedAt)}>
        {t("meter.weekly", "wk {{percent}}", { percent: formatPercent(weekly) })}
      </Text>
    </div>
  );
};

const Readout = ({ provider, pending }: { provider?: ProviderQuotas; pending?: boolean }) => {
  const t = useT();
  const severity = provider ? providerSeverity(provider) : "ok";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
      {provider ? (
        <ProviderReadout provider={provider} />
      ) : (
        <Text textStyle="mono/XS" whiteSpace="nowrap">
          {pending ? "…" : t("meter.none", "Quotas –")}
        </Text>
      )}
      {severity !== "ok" && (
        <span
          style={{
            color: severity === "error" ? "var(--pstdio-fg-error)" : "var(--pstdio-fg-warning)",
            display: "inline-flex",
          }}
        >
          <AlertTriangle size={12} aria-label={t("details.warning", "At risk")} />
        </span>
      )}
    </div>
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
      variant="ghost"
      size="2xs"
      tabIndex={-1}
      h="100dvh"
      color="fg.muted"
      aria-label={provider ? `${provider.label} · ${hint}` : hint}
      aria-busy={pending || undefined}
    >
      <Grid position="relative" textStyle="mono/XS" whiteSpace="nowrap">
        {/* Reserve the full reading and warning slot so the workbench never repositions adjacent items. */}
        <HStack aria-hidden="true" gridArea="1 / 1" visibility="hidden" gap="xs">
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)" }}>
            <Box width="8ch" />
            <p>{t("meter.session", "5h {{percent}}", { percent: "100%" })}</p>
            <p>·</p>
            <p>{t("meter.weekly", "wk {{percent}}", { percent: "100%" })}</p>
          </div>
          <AlertTriangle size={12} />
        </HStack>
        {outgoing && (
          <Box
            key={outgoing.id}
            aria-hidden="true"
            position="absolute"
            inset="0"
            display="flex"
            alignItems="center"
            pointerEvents="none"
            animationName="fade-out"
            animationDuration="fast"
            animationFillMode="forwards"
            _motionReduce={{ display: "none" }}
          >
            <Readout provider={outgoing} />
          </Box>
        )}
        <Box
          key={`current:${provider?.id ?? ""}`}
          gridArea="1 / 1"
          display="flex"
          alignItems="center"
          animationName={outgoing ? "fade-in" : undefined}
          animationDuration="fast"
          _motionReduce={{ animationName: "none" }}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) {
              setTransition((state) => ({ ...state, outgoing: undefined }));
            }
          }}
        >
          <Readout provider={provider} pending={pending} />
        </Box>
      </Grid>
    </Button>
  );
};
