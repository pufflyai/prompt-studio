import "./artifact-reader.css";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, History, LoaderCircle } from "lucide-react";
import { type UIEvent, useState } from "react";
import type { ArtifactContent, ArtifactSummary } from "../artifacts";
import { useArtifactTranslations } from "../translations";
import { HtmlPreview } from "./html-preview";

const VERSION_PAGE_SIZE = 100;
interface ArtifactReaderProps {
  content?: ArtifactContent;
  readError?: string;
  selectedId?: string;
  revisions: ArtifactSummary[];
  onSelect: (revisionId: string) => void;
}

export const ArtifactReader = (props: ArtifactReaderProps) => {
  const { content, readError, selectedId = content?.id, revisions, onSelect } = props;
  const { t, locale } = useArtifactTranslations();
  const [versionLimit, setVersionLimit] = useState(VERSION_PAGE_SIZE);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const latest = revisions[0];
  const title = latest?.title ?? content?.title ?? "";
  const selectedIndex = revisions.findIndex((revision) => revision.id === selectedId);
  const selected = revisions[selectedIndex];
  const selectedLabel =
    selected?.label?.trim() || t("reader.version", "Version {{number}}", { number: revisions.length - selectedIndex });
  const visibleRevisions = revisions.slice(0, versionLimit).map((revision, index) => ({ revision, index }));
  if (selected && selectedIndex >= versionLimit) visibleRevisions.unshift({ revision: selected, index: selectedIndex });
  const loadMoreVersions = (event: UIEvent<HTMLElement>) => {
    const { scrollHeight, clientHeight, scrollTop } = event.currentTarget;
    if (scrollHeight - scrollTop <= clientHeight * 2)
      setVersionLimit((limit) => Math.min(limit + VERSION_PAGE_SIZE, revisions.length));
  };
  let preview = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
      <LoaderCircle className="artifact-loading" aria-hidden />
    </div>
  );
  if (readError) {
    preview = (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
        <p role="alert" className="artifact-library-hint" title={readError}>
          {t("reader.unavailable", "Artifacts unavailable")}
        </p>
      </div>
    );
  } else if (content) {
    preview = (
      <HtmlPreview key={content.id} title={t("reader.preview", "Preview: {{title}}", { title })} html={content.html} />
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0, minHeight: 0, minWidth: 0 }}>
      <header className="artifact-reader-header">
        <Menu
          onOpenChange={(open) => {
            if (!open) setVersionLimit(VERSION_PAGE_SIZE);
          }}
        >
          <MenuTrigger
            render={<Button data-variant="outline" className="artifact-versions-trigger" />}
            aria-label={t("reader.versions", "Versions")}
          >
            <History aria-hidden />
            <span className="artifact-truncate">{selectedLabel}</span>
            <ChevronDown aria-hidden />
          </MenuTrigger>
          <MenuContent align="end" className="artifact-versions-menu" onScroll={loadMoreVersions}>
            <MenuRadioGroup
              aria-label={t("reader.versions", "Versions")}
              value={selectedId}
              onValueChange={(id) => onSelect(id)}
            >
              {visibleRevisions.map(({ revision, index }) => (
                <MenuRadioItem key={revision.id} value={revision.id} closeOnSelect>
                  <span className="artifact-version-text">
                    <span className="artifact-truncate">
                      {revision.label?.trim() ||
                        t("reader.version", "Version {{number}}", { number: revisions.length - index })}
                      {revision.id === latest?.id ? t("reader.latest", " · Latest") : ""}
                    </span>
                    <time className="artifact-library-date" dateTime={revision.publishedAt}>
                      {date.format(new Date(revision.publishedAt))}
                    </time>
                  </span>
                  <MenuItemIndicator>
                    <Check aria-hidden />
                  </MenuItemIndicator>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      </header>
      <div style={{ flex: "1", minHeight: 0, width: "100%", backgroundColor: "var(--ui-muted)", overflow: "hidden" }}>
        {preview}
      </div>
    </div>
  );
};
