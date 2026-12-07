import { Box, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";
import type { ExampleHost } from "../view-context";
import { usePageSelection } from "../view-context";
import { BackToProject } from "./back-to-project";
import { kilnObjects } from "./kiln-data";

export const KilnNav = () => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      height: "100%",
      paddingInline: "var(--pstdio-space-xl)",
      gap: "var(--pstdio-space-xl)",
    }}
  >
    <BackToProject />
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
      <Box boxSize="7" borderRadius="sm" bg="bg.accent-primary.default" display="grid" placeItems="center">
        <ExampleIcon name="Box" color="fg.button.primary.default" />
      </Box>
      <Text textStyle="heading/S/semibold">Kiln</Text>
    </div>
    <div
      style={{
        height: "calc(var(--ui-spacing) * 4)",
        borderLeftWidth: "1px",
        borderLeftStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    />
    <Text textStyle="paragraph/S/medium">Clay Study</Text>
  </div>
);

export const KilnStatus = (props: { host: ExampleHost }) => {
  const { host } = props;
  const selectedId = usePageSelection(host);
  const selected = kilnObjects.find((object) => object.id === selectedId) ?? kilnObjects[0];
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: "100%",
        paddingInline: "var(--pstdio-space-lg)",
        gap: "var(--pstdio-space-xl)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
        <ExampleIcon name={selected.icon} size={12} />
        <Text textStyle="paragraph/XS/regular">{selected.name}</Text>
      </div>
      <Text textStyle="paragraph/XS/regular" color="fg.muted">
        4 objects
      </Text>
      <Text textStyle="paragraph/XS/regular" color="fg.muted">
        Drag to orbit · Scroll to zoom
      </Text>
    </div>
  );
};
