import { Badge, IconButton, Text } from "@chakra-ui/react";
import { ExampleIcon } from "../icon";
import { BackToProject } from "./back-to-project";

export const BoomboxNav = () => (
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
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
      <div
        style={{
          width: "calc(var(--ui-spacing) * 7)",
          height: "calc(var(--ui-spacing) * 7)",
          borderRadius: "9999px",
          backgroundColor: "var(--ui-primary)",
          display: "grid",
          placeItems: "center",
        }}
      >
        <ExampleIcon name="Radio" color="fg.button.primary.default" />
      </div>
      <Text textStyle="heading/S/semibold">Boombox</Text>
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)" }}>
      <IconButton aria-label="Notifications" disabled size="xs" variant="ghost">
        <ExampleIcon name="Bell" />
      </IconButton>
      <Badge colorPalette="green">Ari</Badge>
    </div>
  </div>
);
