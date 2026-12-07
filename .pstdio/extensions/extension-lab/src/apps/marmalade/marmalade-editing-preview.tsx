import { Button, HStack, Input, Text } from "@chakra-ui/react";
import { SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useState } from "react";

import { EditingError } from "../../editing-error";

/** Synthetic exploration only: no extension bridge, storage, project or network connections. */
export const MarmaladeEditingPreview = () => {
  const [title, setTitle] = useState("The Great Wave");
  const [accepted, setAccepted] = useState(title);
  const [error, setError] = useState("");
  const [held, setHeld] = useState(false);
  const [tool, setTool] = useState("Move");
  const commit = () => {
    if (!held) {
      setAccepted(title);
      setError("");
    }
  };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--pstdio-space-xl)",
        padding: "var(--pstdio-space-xl)",
        color: "var(--ui-foreground)",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <HStack gap="xs" flexWrap="wrap" aria-label="Preview controls">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setHeld(!held);
            if (held) {
              setAccepted(title);
              setError("");
            }
          }}
        >
          {held ? "Release commands" : "Hold commands"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setError("The change could not be saved. Your draft is retained.");
            setHeld(false);
          }}
        >
          Fail command
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setTitle(accepted);
            setError("");
          }}
        >
          Cancel preview
        </Button>
      </HStack>
      <div style={{ display: "flex", alignItems: "stretch", gap: "var(--pstdio-space-xl)", flexWrap: "wrap" }}>
        <SimpleCard style={{ flex: 1, minWidth: 0 }}>
          <SimpleCardBody>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
              <Text textStyle="label/M/medium">Canvas</Text>
              <Text textStyle="paragraph/L/regular">{title}</Text>
              <Text textStyle="label/XS" color="fg.muted">
                {tool}
              </Text>
              {error ? (
                <EditingError
                  error={error}
                  retry={() => {
                    setHeld(false);
                    setAccepted(title);
                    setError("");
                  }}
                />
              ) : null}
            </div>
          </SimpleCardBody>
        </SimpleCard>
        <SimpleCard style={{ flex: 1, minWidth: 0 }}>
          <SimpleCardBody>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
              <Text textStyle="label/M/medium">Layers</Text>
              <p>{title}</p>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                {["Move", "Hand"].map((value) => (
                  <Button
                    key={value}
                    size="xs"
                    variant={tool === value ? "solid" : "ghost"}
                    onClick={() => setTool(value)}
                  >
                    {value}
                  </Button>
                ))}
              </div>
            </div>
          </SimpleCardBody>
        </SimpleCard>
        <SimpleCard style={{ flex: 1, minWidth: 0 }}>
          <SimpleCardBody>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
              <Text textStyle="label/M/medium">Properties</Text>
              <Input
                aria-label="Layer text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setTitle(accepted);
                }}
              />
            </div>
          </SimpleCardBody>
        </SimpleCard>
      </div>
    </div>
  );
};
