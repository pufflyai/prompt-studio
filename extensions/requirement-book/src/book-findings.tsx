import { Badge, Button, Text } from "@chakra-ui/react";
import { SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { RuleTag } from "./book-resource-tag";
import type { BookData } from "./read";

interface Props {
  finding: BookData["findings"][number];
  onRead: (id: string) => void;
  onOpen: (ref: string) => void;
  onResolve: () => void;
}
export function BookFinding(props: Props) {
  const { finding, onRead, onOpen, onResolve } = props;
  return (
    <SimpleCard>
      <SimpleCardBody>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <Badge colorPalette={finding.kind === "violation" ? "red" : "orange"}>
              {finding.kind.replaceAll("-", " ")}
            </Badge>
            {finding.resolved && <Badge colorPalette="green">Resolved</Badge>}
            {finding.unread && !finding.resolved && <Badge colorPalette="blue">New</Badge>}
          </div>
          <Text as="h2" textStyle="label/L/medium">
            {finding.title}
          </Text>
          <Text textStyle="paragraph/S/regular">{finding.explanation}</Text>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            {finding.requirements.map((ref) => (
              <RuleTag key={ref} reference={ref} onOpen={onOpen} />
            ))}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "end",
            }}
          >
            <Button size="xs" variant="ghost" onClick={() => onRead(finding.id)}>
              Mark read
            </Button>
            <Button size="xs" variant="outline" disabled={finding.resolved} onClick={onResolve}>
              {finding.resolved ? "Resolved" : "Resolve finding"}
            </Button>
          </div>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
}
