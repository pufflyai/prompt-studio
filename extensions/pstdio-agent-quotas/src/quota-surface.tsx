import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { QuotaList } from "./components/quota-list";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

interface QuotaSurfaceProps {
  providers?: ProviderQuotas[];
  current?: ProviderQuotas;
  canShowAll?: boolean;
  pending?: boolean;
  error?: string;
  onDismissError(): void;
  now: number;
}

export const QuotaSurface = (props: QuotaSurfaceProps) => {
  const { providers, current, canShowAll, pending, error, onDismissError, now } = props;
  const [showAll, setShowAll] = useState(false);
  const [detailedProvider, setDetailedProvider] = useState<string>();
  const header = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [naturalHeight, setNaturalHeight] = useState<number>();
  useLayoutEffect(() => {
    const heading = header.current;
    const readings = content.current;
    if (!heading || !readings) return;
    // The host measures the full content. Only the ScrollArea viewport is constrained by the iframe height.
    const measure = () => setNaturalHeight(heading.offsetHeight + readings.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(heading);
    observer.observe(readings);
    measure();
    return () => observer.disconnect();
  }, []);

  const t = useT();
  const currentReport = providers?.find((provider) => provider.id === current?.id);
  const active = currentReport ?? current;
  const allProviders =
    providers && currentReport
      ? [currentReport, ...providers.filter((provider) => provider.id !== currentReport.id)]
      : providers;
  const quickProviders = active ? [active] : undefined;
  const visibleProviders = showAll ? allProviders : quickProviders;
  const reading = showAll ? providers === undefined : !active && pending;
  return (
    <div style={{ minHeight: naturalHeight }}>
      <section className="quota-surface" aria-label={t("views.details", "Agent quotas")}>
        <div ref={header} className="quota-surface-header">
          <h2>{t("views.details", "Agent quotas")}</h2>
          {(canShowAll || showAll) && (
            <Button
              data-size="xs"
              data-variant="ghost"
              aria-controls="quota-readings"
              aria-expanded={showAll}
              onClick={() => {
                if (showAll && detailedProvider !== active?.id) setDetailedProvider(undefined);
                setShowAll(!showAll);
              }}
            >
              {showAll ? t("details.showCurrent", "Show current") : t("details.showAll", "Show all")}
              {showAll ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </Button>
          )}
        </div>
        <ScrollArea className="quota-scroll">
          <ScrollAreaViewport>
            <ScrollAreaContent ref={content}>
              <div id="quota-readings" className="quota-readings" aria-busy={reading && !error}>
                {error && (
                  <div role="alert" className="quota-alert">
                    <p>{error}</p>
                    <Button
                      data-size="2xs"
                      data-variant="ghost"
                      aria-label={t("details.dismiss", "Dismiss error")}
                      onClick={onDismissError}
                    >
                      <X size={14} />
                    </Button>
                  </div>
                )}
                {reading && !error && (
                  <p role="status" className="quota-loading">
                    {t("details.reading", "Reading quotas…")}
                  </p>
                )}
                {(visibleProviders || (!reading && !error)) && (
                  <QuotaList
                    providers={visibleProviders ?? []}
                    detailedProvider={detailedProvider}
                    onToggleDetails={(id) => setDetailedProvider(detailedProvider === id ? undefined : id)}
                    now={now}
                  />
                )}
              </div>
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar orientation="vertical">
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      </section>
    </div>
  );
};
