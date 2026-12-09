import type { ReactNode } from "react";
import { TokenEditorOverlay, TokenPreviewScope } from "@/components/internal/style-guide";
import { useTokenEditorValues } from "@/components/internal/token-editor-state";
import { useThemePreference } from "@/utils/theme-preference";
import { GalleryFrame } from "./section-layout";
import { BadgesSection } from "./sections/badges-section";
import { ButtonsSection } from "./sections/buttons-section";
import { CompositesSection } from "./sections/composites-section";
import { FeedbackSection } from "./sections/feedback-section";
import { InputsSection } from "./sections/inputs-section";
import { LayoutSection } from "./sections/layout-section";
import { NavigationIdentitySection } from "./sections/navigation-identity-section";
import { OverlaysSection } from "./sections/overlays-section";
import { PanelsSection } from "./sections/panels-section";

// Compare component families with each frame's theme; the token editor tunes values live.
const TokenizedGallery = (props: { children: ReactNode }) => {
  const { children } = props;
  const { themePreference, themePreferences } = useThemePreference();
  const { basePresetId, baseValues, values, setValues } = useTokenEditorValues({ themePreference, themePreferences });
  return (
    <TokenPreviewScope values={values}>
      <TokenEditorOverlay basePresetId={basePresetId} baseValues={baseValues} values={values} onChange={setValues} />
      {children}
    </TokenPreviewScope>
  );
};
export const ComponentGallery = () => (
  <TokenizedGallery>
    <GalleryFrame
      kicker="Foundations"
      title="Component gallery"
      summary="Every lightweight @pstdio/ui family on one canvas. Open the token editor to explore presets and tune token values against the live gallery."
    >
      <ButtonsSection />
      <InputsSection />
      <NavigationIdentitySection />
      <FeedbackSection />
      <BadgesSection />
      <OverlaysSection />
      <LayoutSection />
    </GalleryFrame>
  </TokenizedGallery>
);
export const CompositesGallery = () => (
  <TokenizedGallery>
    <GalleryFrame
      kicker="Composites"
      title="Advanced component gallery"
      summary="Higher-level @pstdio/ui surfaces composed from primitives and local patterns. Use these examples before assembling dense product workflows from scratch."
    >
      <CompositesSection />
    </GalleryFrame>
  </TokenizedGallery>
);
export const PanelsGallery = () => (
  <TokenizedGallery>
    <GalleryFrame
      kicker="Panels"
      title="Panel gallery"
      summary="Reusable panel shells and framed content layouts for dense application surfaces."
    >
      <PanelsSection />
    </GalleryFrame>
  </TokenizedGallery>
);
