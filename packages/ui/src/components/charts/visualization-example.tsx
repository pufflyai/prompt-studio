import { Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { SimpleCard, SimpleCardBody } from "../primitives/simple-card";
export function VisualizationExample({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SimpleCard>
      <SimpleCardBody>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <Text textStyle="label/M/medium">{title}</Text>
          <div style={{ height: "20rem", minWidth: 0 }}>{children}</div>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
}
