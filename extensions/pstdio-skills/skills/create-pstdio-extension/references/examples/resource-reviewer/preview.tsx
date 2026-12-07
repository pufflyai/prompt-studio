import { createWebviewClient, type GuestHost, type PropsStore, type ResourceRef } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { useState, useSyncExternalStore } from "react";
import { defaultSettings, getItem } from "./catalog";
import type { commands } from "./commands";
import { useReviewSettings } from "./use-review-settings";
import "./preview.css";

export interface PreviewProps {
  resource?: ResourceRef;
}
interface PreviewRootProps {
  host: GuestHost;
  propsStore: PropsStore<PreviewProps>;
}
interface ReviewPreviewProps {
  host: GuestHost;
  id: string;
}

const ReviewPreview = (props: ReviewPreviewProps) => {
  const { host, id } = props;
  const { settings, error } = useReviewSettings(host, id);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const reset = async () => {
    setSaving(true);
    setSaveError(undefined);
    try {
      await createWebviewClient<typeof commands>(host).commands["review.update"]({ id, ...defaultSettings(id) });
    } catch (reason) {
      setSaveError(String(reason));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="review-preview">
      <ScrollArea className="review-preview-scroll">
        <ScrollAreaViewport aria-label="Review preview">
          <ScrollAreaContent className="review-preview-content">
            {error || saveError ? <p role="alert">{error ?? saveError}</p> : null}
            {settings ? (
              <>
                <h2>{settings.heading}</h2>
                <p>{getItem(id).description}</p>
                {settings.showDetails ? (
                  <div className="review-preview-sections">
                    {["Purpose", "Inputs", "Output", "Review", "Ownership", "Next steps"].map((section) => (
                      <section key={section}>
                        <h3>{section}</h3>
                        <p>
                          Sample {section.toLowerCase()} for {getItem(id).label.toLowerCase()}. Review this detail with
                          your team before continuing.
                        </p>
                      </section>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p role="status">Loading preview…</p>
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="vertical">
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
      <footer>
        <Button data-size="sm" data-variant="ghost" disabled={saving || !settings} onClick={() => void reset()}>
          Reset settings
        </Button>
      </footer>
    </div>
  );
};

export const PreviewRoot = (props: PreviewRootProps) => {
  const { host, propsStore } = props;
  const { resource } = useSyncExternalStore(propsStore.subscribe, propsStore.get, propsStore.get);
  if (!resource) return <p className="review-preview-empty">Select a review item.</p>;
  // Rebinding a single-instance view resets transient UI state, not saved settings.
  return <ReviewPreview key={resource.id} host={host} id={resource.id} />;
};
