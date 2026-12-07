import { Text } from "@chakra-ui/react";
import type { ReactNode } from "react";

export interface InfoCardProps {
  title: string;
  description: string;
  infoItems?: Array<{ label: string; value: ReactNode }>;
  actions?: ReactNode | ReactNode[];
  badge?: ReactNode;
}

export const InfoCard = (props: InfoCardProps) => {
  const { title, description, infoItems = [], actions, badge } = props;
  const hasInfoItems = infoItems.length > 0;

  const renderedActions = (() => {
    if (!actions) return null;

    return Array.isArray(actions) ? actions : [actions];
  })();

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <div
        className="pstdio-row"
        style={{ alignItems: "flex-start", justifyContent: "space-between", gap: "var(--pstdio-space-xl)" }}
      >
        <div className="pstdio-stack" style={{ flex: "1", minWidth: 0 }}>
          <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
            {badge}
            <Text textStyle="heading/M">{title}</Text>
          </div>
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            {description}
          </Text>
        </div>

        {renderedActions ? (
          <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", alignItems: "center" }}>
            {renderedActions.map((action, index) => (
              <div className="pstdio-stack" key={`info-card-action-${index}`} style={{ gap: 0 }}>
                {action}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {hasInfoItems ? (
        <div
          className="pstdio-row"
          style={{ gap: "var(--pstdio-space-2xl)", marginTop: "var(--pstdio-space-lg)", flexWrap: "wrap" }}
        >
          {infoItems.map((info, index) => (
            <div className="pstdio-stack" key={`info-item-${index}`} style={{ gap: "2px" }}>
              <Text textStyle="label/S/medium" color="fg.muted">
                {info.label}
              </Text>
              {typeof info.value === "string" ? <Text textStyle="paragraph/S/regular">{info.value}</Text> : info.value}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};
