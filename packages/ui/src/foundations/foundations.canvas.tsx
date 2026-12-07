import { Box, Text } from "@chakra-ui/react";

export default { title: "UI V1/Design system/Foundations/Tokens" };

export const FoundationColors = () => (
  <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-2xl)" }}>
    <Text textStyle="heading/M">Colors</Text>
    <div
      className="pstdio-grid"
      style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "var(--pstdio-space-xl)" }}
    >
      {[
        "bg",
        "bg.subtle",
        "bg.muted",
        "bg.hover",
        "bg.active",
        "fg",
        "fg.muted",
        "fg.subtle",
        "fg.info",
        "fg.success",
        "fg.warning",
        "fg.error",
        "border",
        "border.subtle",
        "bg.button.primary.default",
        "fg.button.primary.default",
      ].map((token) => (
        <div className="pstdio-stack" key={token} style={{ gap: "var(--pstdio-space-md)" }}>
          <Box bg={token} minH="touch-target" borderWidth="1px" borderColor="border.subtle" borderRadius="xs" />
          <Text textStyle="mono/XS">{token}</Text>
        </div>
      ))}
    </div>
  </div>
);

const typeStyles = [
  "heading/display/L",
  "heading/XL",
  "heading/L",
  "heading/M",
  "heading/S",
  "label/L/medium",
  "label/M/medium",
  "label/S/medium",
  "label/XS/medium",
  "label/XS/caps",
  "paragraph/M/regular",
  "paragraph/S/regular",
  "mono/XS",
] as const;
export const FoundationTypography = () => (
  <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-2xl)" }}>
    <Text textStyle="heading/M">Typography</Text>
    {typeStyles.map((style) => (
      <div className="pstdio-stack" key={style} style={{ gap: "var(--pstdio-space-md)" }}>
        <Text textStyle="mono/XS" color="fg.muted">
          {style}
        </Text>
        <Text textStyle={style}>{style.startsWith("mono") ? "bun run build" : "Compose, test and ship prompts"}</Text>
      </div>
    ))}
  </div>
);

const spacing = [
  "3xs",
  "2xs",
  "xs",
  "compact",
  "sm",
  "comfortable",
  "md",
  "lg",
  "xl",
  "2xl",
  "3xl",
  "3.5xl",
  "4xl",
  "4.5xl",
  "5xl",
] as const;
const radii = ["none", "2xs", "xs", "compact", "sm", "md", "lg", "xl", "full"] as const;
export const FoundationSpacing = () => (
  <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-xl)", gap: "var(--pstdio-space-2xl)" }}>
    <Text textStyle="heading/M">Spacing &amp; radius</Text>
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      {spacing.map((token) => (
        <div className="pstdio-flex" key={token} style={{ alignItems: "center", gap: "var(--pstdio-space-xl)" }}>
          <Text flex="1" textStyle="mono/XS">
            {token}
          </Text>
          <Box paddingStart={token} py="2xs" bg="fg.muted" />
        </div>
      ))}
    </div>
    <div
      className="pstdio-grid"
      style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "var(--pstdio-space-xl)" }}
    >
      {radii.map((token) => (
        <div className="pstdio-stack" key={token} style={{ gap: "var(--pstdio-space-md)" }}>
          <Box p="lg" bg="bg.muted" borderWidth="1px" borderColor="border" borderRadius={token} />
          <Text textStyle="mono/XS">{token}</Text>
        </div>
      ))}
    </div>
  </div>
);
