import { Button, Text } from "@chakra-ui/react";
import { ResizableSplitLayout, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { MarmaladePropertyInput } from "./marmalade-property-input";

/** Synthetic layout exploration; the live inspector stores sizes through host preferences. */
const Properties = () => {
  const [accepted, setAccepted] = useState("The Great Wave");
  const [draft, setDraft] = useState(accepted);
  return (
    <div
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: "var(--pstdio-space-lg)" }}
    >
      <Text textStyle="label/S/medium">Properties</Text>
      <ScrollArea flex="1" minH="0">
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
          <MarmaladePropertyInput
            id="proposal-layer-name"
            label="Layer name"
            value={accepted}
            required
            onPreview={setDraft}
            onEdit={(value) => {
              setAccepted(value);
              setDraft(value);
            }}
            onCancel={() => setDraft(accepted)}
          />
          <Text textStyle="label/S/regular">{draft}</Text>
        </div>
      </ScrollArea>
    </div>
  );
};

const Layers = () => (
  <div
    style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: "var(--pstdio-space-lg)" }}
  >
    <Text textStyle="label/S/medium">Layers</Text>
    <ScrollArea flex="1" minH="0">
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
        {Array.from({ length: 24 }, (_, index) => (
          <Button key={index} size="xs" variant="ghost">
            Layer {index + 1}
          </Button>
        ))}
      </div>
    </ScrollArea>
  </div>
);

export const MarmaladeInspectorPreview = () => {
  const [size, setSize] = useState(240);
  const [open, setOpen] = useState(true);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        minHeight: 0,
        gap: "var(--pstdio-space-lg)",
        padding: "var(--pstdio-space-xl)",
        backgroundColor: "var(--ui-background)",
        color: "var(--ui-foreground)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        <Button size="xs" variant="outline" onClick={() => setOpen(!open)}>
          {open ? "Close preview" : "Reopen preview"}
        </Button>
        <Text textStyle="label/XS" color="fg.muted">
          Preview retains group size only in memory.
        </Text>
      </div>
      {open ? (
        <div style={{ flex: "1", minHeight: 0, minWidth: 0 }}>
          <ResizableSplitLayout
            h="full"
            resizableSide="bottom"
            defaultSizePx={size}
            minSizePx={96}
            contentMinSizePx={160}
            collapsible={false}
            resizeLabel="Resize layers group"
            onSizeChange={setSize}
            resizablePanel={<Layers />}
            contentPanel={<Properties />}
          />
        </div>
      ) : null}
    </div>
  );
};
