import { Badge, Button, Icon, Text } from "@chakra-ui/react";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { SimpleCard, SimpleCardBody } from "@/components/primitives/simple-card";

export interface IntegrationCardProps {
  icon: ReactNode;
  name: string;
  description: string;
  id: string;
  version?: string;
  category?: string;
  active?: boolean;
  actionLabel?: string;
}

export const IntegrationCard = (props: IntegrationCardProps) => {
  const { icon, name, description, id, version, category, active = false, actionLabel } = props;

  return (
    <SimpleCard>
      <SimpleCardBody>
        <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 4)", alignItems: "flex-start" }}>
          <Icon boxSize="1em" fontSize="2xl" flexShrink="0" color="fg.muted">
            {icon}
          </Icon>
          <div style={{ flex: "1", minWidth: 0 }}>
            <div className="pstdio-stack" style={{ gap: "calc(var(--ui-spacing) * 1)" }}>
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)", flexWrap: "wrap" }}>
                <Text textStyle="sm" fontWeight="semibold">
                  {name}
                </Text>
                <Badge size="sm" variant="outline">
                  {id}
                </Badge>
                {version && (
                  <Badge size="sm" variant="outline">
                    v{version}
                  </Badge>
                )}
                {category && (
                  <Badge size="sm" variant="outline">
                    {category}
                  </Badge>
                )}
              </div>
              <p style={{ color: "var(--ui-muted-foreground)" }}>{description}</p>
            </div>
          </div>
          <Button
            type="button"
            disabled={active}
            size="sm"
            variant="outline"
            colorPalette="gray"
            bg="bg"
            flexShrink="0"
          >
            {active && (
              <Icon color="fg.success">
                <Check />
              </Icon>
            )}
            {actionLabel ?? (active ? "Active" : "Connect")}
          </Button>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};
