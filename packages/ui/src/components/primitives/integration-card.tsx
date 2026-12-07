import { Badge } from "@pstdio/ui-core/components";
import { Button } from "@ui-sdk/react/button";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { SimpleCard, SimpleCardBody } from "@/components/primitives/simple-card";
import "./integration-card.css";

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
          <span aria-hidden="true" className="pstdio-integration-icon">
            {icon}
          </span>
          <div style={{ flex: "1", minWidth: 0 }}>
            <div className="pstdio-stack" style={{ gap: "calc(var(--ui-spacing) * 1)" }}>
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)", flexWrap: "wrap" }}>
                <span className="pstdio-integration-name">{name}</span>
                <Badge className="pstdio-integration-badge">{id}</Badge>
                {version && <Badge className="pstdio-integration-badge">v{version}</Badge>}
                {category && <Badge className="pstdio-integration-badge">{category}</Badge>}
              </div>
              <p className="pstdio-integration-description">{description}</p>
            </div>
          </div>
          <Button
            type="button"
            disabled={active}
            data-size="sm"
            data-variant="outline"
            className="pstdio-integration-action"
          >
            {active && <Check aria-hidden="true" />}
            {actionLabel ?? (active ? "Active" : "Connect")}
          </Button>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};
