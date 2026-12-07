import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { FileText, LoaderCircle, Workflow } from "lucide-react";
import type { ArtifactExample } from "../create-artifact";
import { useArtifactTranslations } from "../translations";

interface ArtifactCreationExamplesProps {
  onCreate: (example: ArtifactExample) => void;
  creating?: ArtifactExample;
}

export const ArtifactCreationExamples = (props: ArtifactCreationExamplesProps) => {
  const { onCreate, creating } = props;
  const { t } = useArtifactTranslations();
  const examples = [
    {
      id: "brief" as const,
      Icon: FileText,
      title: t("library.briefTitle", "Project brief"),
      description: t("library.briefDescription", "Goals, decisions, and next steps"),
    },
    {
      id: "diagram" as const,
      Icon: Workflow,
      title: t("library.diagramTitle", "System diagram"),
      description: t("library.diagramDescription", "Components, connections, and data flow"),
    },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
        <p className="artifact-library-label">{t("library.makeNew", "Make something new")}</p>
        <p className="artifact-library-hint">
          {t(
            "library.creationHint",
            "Choose an example to start an agent session, or ask any session to create and publish an interactive page. It will appear here.",
          )}
        </p>
      </div>
      <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "var(--pstdio-space-lg)" }}>
        {examples.map((example) => (
          <Tooltip key={example.id} type="description" delay={300}>
            <TooltipTrigger
              render={
                <Button
                  data-variant="outline"
                  data-size="sm"
                  aria-busy={creating === example.id}
                  disabled={!!creating}
                  onClick={() => onCreate(example.id)}
                >
                  {creating === example.id ? (
                    <LoaderCircle aria-hidden className="artifact-loading" />
                  ) : (
                    <example.Icon aria-hidden="true" />
                  )}
                  {example.title}
                </Button>
              }
            />
            <TooltipContent>{example.description}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
};
