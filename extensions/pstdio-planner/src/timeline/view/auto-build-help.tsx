import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ArrowUpRight, Info } from "lucide-react";
import "./planner-timeline.css";

interface AutoBuildHelpProps {
  t: (key: string, fallback?: string) => string;
}

export function AutoBuildHelp(props: AutoBuildHelpProps) {
  const { t } = props;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("timeline.autoBuild.about", "About Auto Build")}
        render={<Button data-size="xs" data-variant="ghost" />}
      >
        <Info aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" aria-label={t("timeline.autoBuild.about", "About Auto Build")}>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <p className="planner-timeline-copy">
            {t(
              "timeline.autoBuild.description",
              "A supervisor uses your prompt to assign valid, unassigned tickets as capacity becomes available. It sleeps between checks and resumes when more work can run.",
            )}
          </p>
          <a
            className="planner-auto-build-documentation"
            href="https://prompt.studio/docs/extensions/planner/auto-build/"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("timeline.autoBuild.documentation", "Auto Build documentation")}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </PopoverContent>
    </Popover>
  );
}
