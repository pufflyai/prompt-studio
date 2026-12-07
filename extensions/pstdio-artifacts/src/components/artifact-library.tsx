import "./artifact-library.css";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { ArtifactSummary } from "../artifacts";
import type { ArtifactExample } from "../create-artifact";
import { useArtifactTranslations } from "../translations";
import { ArtifactCreationExamples } from "./artifact-creation-examples";
import { ArtifactThumbnail, type LoadArtifactPreview } from "./artifact-thumbnail";

interface ArtifactLibraryProps {
  items: ArtifactSummary[];
  onOpen: (item: ArtifactSummary) => void;
  loadPreview: LoadArtifactPreview;
  onCreate: (example: ArtifactExample) => void;
  creating?: ArtifactExample;
}

const editedDate = (value: string, { t, locale }: ReturnType<typeof useArtifactTranslations>) => {
  const date = new Date(value);
  const hours = Math.max(0, Math.floor((Date.now() - date.getTime()) / 3_600_000));
  if (hours === 0) return t("library.editedNow", "Edited just now");
  if (hours < 24)
    return t("library.editedAt", "Edited {{date}}", {
      date: new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-hours, "hour"),
    });
  if (hours < 48) return t("library.editedYesterday", "Edited yesterday");
  return t("library.editedAt", "Edited {{date}}", {
    date: date.toLocaleDateString(locale, { month: "short", day: "numeric" }),
  });
};

export const ArtifactLibrary = (props: ArtifactLibraryProps) => {
  const { items, onOpen, loadPreview, onCreate, creating } = props;
  const translations = useArtifactTranslations();
  const { t } = translations;
  return (
    <ScrollArea className="artifact-library-scroll">
      <ScrollAreaViewport>
        <ScrollAreaContent className="artifact-library">
          <ArtifactCreationExamples onCreate={onCreate} creating={creating} />
          <hr />
          {items.length > 0 ? (
            <div className="artifact-library-grid">
              {items.map((item) => (
                <button
                  key={item.artifactId}
                  type="button"
                  className="artifact-library-card"
                  aria-label={item.title}
                  onClick={() => onOpen(item)}
                >
                  <ArtifactThumbnail item={item} loadPreview={loadPreview} />
                  <div className="artifact-library-details">
                    <p className="artifact-library-label artifact-truncate">{item.title}</p>
                    <p className="artifact-library-date">{editedDate(item.publishedAt, translations)}</p>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <section className="artifact-library-empty">
              <h2>{t("library.emptyTitle", "Your first artifact starts with an idea")}</h2>
              <p>{t("library.emptyHint", "Ask an agent to create and publish an interactive HTML page.")}</p>
            </section>
          )}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
