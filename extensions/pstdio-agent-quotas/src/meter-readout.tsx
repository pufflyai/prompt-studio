import { Box, Button, HStack, Text } from "@chakra-ui/react";
import { AlertTriangle, Clock } from "lucide-react";
import { useState } from "react";
import { QuotaIcon } from "./components/quota-icon";
import {
  formatPercent,
  formatReadingTime,
  headlineLimits,
  isModelSpecific,
  providerSeverity,
  remainingColor,
} from "./format";
import { hasReadings, type ProviderQuotas, type QuotaLimit } from "./shared";
import { useT } from "./translations";

/** The harness icon names the provider; the short name stands in when the host listed no icon. */
const ProviderMark = ({ provider }: { provider: ProviderQuotas }) =>
  provider.icon ? (
    <Box as="span" display="inline-flex" flexShrink={0}>
      <QuotaIcon name={provider.icon} size={12} />
    </Box>
  ) : (
    <Text textStyle="mono/XS">{provider.short}</Text>
  );

const ProviderReadout = (props: { provider: ProviderQuotas }) => {
  const { provider } = props;
  const t = useT();
  const limits = provider.limits.filter((limit) => !isModelSpecific(limit));
  const { session, weekly } = headlineLimits({ ...provider, limits });
  const color = (limit: QuotaLimit) =>
    provider.lastSuccessfulAt ? "fg.muted" : remainingColor(limit, Date.parse(provider.checkedAt));
  if (!hasReadings(provider) || !limits.length) {
    return (
      <HStack gap="2xs" whiteSpace="nowrap">
        <ProviderMark provider={provider} />
        <Text textStyle="mono/XS" color="fg.subtle">
          –
        </Text>
      </HStack>
    );
  }
  if (!session && !weekly && limits[0]) {
    const limit = limits[0];
    return (
      <HStack gap="2xs" whiteSpace="nowrap">
        <ProviderMark provider={provider} />
        <Text textStyle="mono/XS" color={color(limit)}>
          {formatPercent(limit)}
        </Text>
      </HStack>
    );
  }
  return (
    <HStack gap="2xs" whiteSpace="nowrap">
      <ProviderMark provider={provider} />
      {session && (
        <Text textStyle="mono/XS" color={color(session)}>
          {t("meter.session", "5h {{percent}}", { percent: formatPercent(session) })}
        </Text>
      )}
      {session && weekly && (
        <Text textStyle="mono/XS" color="fg.subtle">
          ·
        </Text>
      )}
      {weekly && (
        <Text textStyle="mono/XS" color={color(weekly)}>
          {t("meter.weekly", "wk {{percent}}", { percent: formatPercent(weekly) })}
        </Text>
      )}
    </HStack>
  );
};

const Readout = ({ provider, pending }: { provider?: ProviderQuotas; pending?: boolean }) => {
  const t = useT();
  const severity = provider ? providerSeverity(provider) : "ok";
  return (
    <HStack gap="xs">
      {provider ? (
        <ProviderReadout provider={provider} />
      ) : (
        <Text textStyle="mono/XS" whiteSpace="nowrap">
          {pending ? "…" : t("meter.none", "Quotas –")}
        </Text>
      )}
      {provider?.lastSuccessfulAt && <Clock size={12} aria-hidden="true" />}
      {severity !== "ok" && (
        <Box as="span" color={severity === "error" ? "fg.error" : "fg.warning"} display="inline-flex">
          <AlertTriangle size={12} aria-label={t("details.warning", "At risk")} />
        </Box>
      )}
    </HStack>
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
  const updated = provider?.lastSuccessfulAt
    ? t("details.lastUpdated", "Last updated {{time}}", { time: formatReadingTime(provider.lastSuccessfulAt) })
    : undefined;
  const outgoing = transition.outgoing;
  return (
    <Button
      variant="ghost"
      size="2xs"
      tabIndex={-1}
      h="100dvh"
      color="fg.muted"
      title={updated}
      aria-label={[provider?.label, updated, hint].filter(Boolean).join(" · ")}
      aria-busy={pending || undefined}
    >
      <Box position="relative" textStyle="mono/XS" whiteSpace="nowrap">
        {outgoing && (
          <Box
            key={outgoing.id}
            aria-hidden="true"
            position="absolute"
            inset="0"
            display="flex"
            alignItems="center"
            overflow="hidden"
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
      </Box>
    </Button>
  );
};
