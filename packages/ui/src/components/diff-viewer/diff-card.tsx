import { Button } from "@ui-sdk/react/button";
import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { DiffBubble } from "./diff-bubble";
import { DiffCardContent } from "./diff-card-content";
import { isBinaryDiffPath, isGeneratedDiffPath, isImageDiffPath, isLargeDiffContent } from "./diff-size";
import type { DiffViewMode } from "./types";
import "./diff-viewer.css";

export interface Diff {
  change: "added" | "deleted" | "modified" | "renamed" | "copied" | "permissionChange";
  oldPath?: string;
  newPath?: string;
  oldContent?: string;
  newContent?: string;
  additions?: number;
  deletions?: number;
}

interface DiffCardProps {
  diff: Diff;
  isSelected?: boolean;
  isExpanded?: boolean;
  onToggleExpanded?: () => void;
  onSelect?: () => void;
  onLoadDiff?: (path: string) => Promise<void>;
  hasOptedIntoLargeDiff?: boolean;
  onShowFullDiff?: () => void;
  diffViewMode?: DiffViewMode;
}

interface DiffCardHeaderProps {
  diff: Diff;
  isExpanded?: boolean;
  onToggleExpanded?: () => void;
}

export const shouldAutoLoadDiffContent = (input: {
  isExpanded: boolean;
  isSelected: boolean;
  hasDiffContent: boolean;
  isLargeDiff: boolean;
  isGeneratedDiff: boolean;
  isBinaryDiff: boolean;
  requestedPath: string | null;
  filePath: string;
}) => {
  const {
    isExpanded,
    isSelected,
    hasDiffContent,
    isLargeDiff,
    isGeneratedDiff,
    isBinaryDiff,
    requestedPath,
    filePath,
  } = input;

  return (
    isExpanded &&
    isSelected &&
    !hasDiffContent &&
    !isLargeDiff &&
    !isGeneratedDiff &&
    !isBinaryDiff &&
    requestedPath !== filePath
  );
};

export const resolveRequestedDiffPath = (input: {
  requestedPath: string | null;
  filePath: string;
  hasDiffContent: boolean;
}) => {
  const { requestedPath, filePath, hasDiffContent } = input;

  if (requestedPath === filePath && hasDiffContent) {
    return null;
  }

  return requestedPath;
};

export const shouldShowDiffStats = (filePath: string) => !isImageDiffPath(filePath);

export const resolveDiffFilePath = (diff: Diff) => diff.newPath || diff.oldPath || "unknown";

const useDiffContentLoader = (input: {
  filePath: string;
  isExpanded: boolean;
  isSelected: boolean;
  hasDiffContent: boolean;
  isLargeDiff: boolean;
  isGeneratedDiff: boolean;
  isBinaryDiff: boolean;
  onLoadDiff?: (path: string) => Promise<void>;
}) => {
  const { filePath, isExpanded, isSelected, hasDiffContent, isLargeDiff, isGeneratedDiff, isBinaryDiff, onLoadDiff } =
    input;
  const [isLoadingDiff, setLoadingDiff] = useState(false);
  const [requestedPath, setRequestedPath] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  const loadDiff = async () => {
    if (!onLoadDiff || isLoadingDiff) return;

    setRequestedPath(filePath);
    setLoadError(false);
    setLoadingDiff(true);
    try {
      await onLoadDiff(filePath);
    } catch {
      setRequestedPath(null);
      setLoadError(true);
    } finally {
      setLoadingDiff(false);
    }
  };

  const shouldAutoLoadDiff = shouldAutoLoadDiffContent({
    isExpanded,
    isSelected,
    hasDiffContent,
    isLargeDiff,
    isGeneratedDiff,
    isBinaryDiff,
    requestedPath,
    filePath,
  });

  useEffect(() => {
    setRequestedPath((current) => resolveRequestedDiffPath({ requestedPath: current, filePath, hasDiffContent }));
  }, [filePath, hasDiffContent]);

  useEffect(() => {
    if (!onLoadDiff || !shouldAutoLoadDiff || loadError) {
      return;
    }

    void loadDiff();
  });

  return {
    isLoadingDiff,
    loadError,
    shouldAutoLoadDiff: Boolean(onLoadDiff) && shouldAutoLoadDiff && !loadError,
    loadDiff,
  };
};

export const DiffCard = (props: DiffCardProps) => {
  const {
    diff,
    isSelected = false,
    isExpanded = true,
    onToggleExpanded,
    onSelect,
    onLoadDiff,
    hasOptedIntoLargeDiff = false,
    onShowFullDiff,
    diffViewMode = "unified",
  } = props;

  const filePath = resolveDiffFilePath(diff);
  const oldContent = diff.oldContent || "";
  const newContent = diff.newContent || "";
  const isLargeDiff = isLargeDiffContent(diff);
  const isGeneratedDiff = isGeneratedDiffPath(filePath);
  const isBinaryDiff = isBinaryDiffPath(filePath);
  const blocksDiffContentLoad = isBinaryDiff && !isImageDiffPath(filePath);
  const hasDiffContent = diff.oldContent !== undefined || diff.newContent !== undefined;
  const { isLoadingDiff, loadError, shouldAutoLoadDiff, loadDiff } = useDiffContentLoader({
    filePath,
    isExpanded,
    isSelected,
    hasDiffContent,
    isLargeDiff: isLargeDiff && !hasOptedIntoLargeDiff,
    isGeneratedDiff,
    isBinaryDiff: blocksDiffContentLoad,
    onLoadDiff,
  });

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: The card supports pointer selection and the file tree supplies keyboard selection.
    <div
      className="pstdio-diff-card"
      data-testid="diff-card"
      data-selected={isSelected || undefined}
      onClick={onSelect}
    >
      <DiffCardHeader diff={diff} isExpanded={isExpanded} onToggleExpanded={onToggleExpanded} />

      <DiffCardContent
        diff={diff}
        filePath={filePath}
        oldContent={oldContent}
        newContent={newContent}
        isExpanded={isExpanded}
        isLargeDiff={isLargeDiff}
        isGeneratedDiff={isGeneratedDiff}
        isBinaryDiff={blocksDiffContentLoad}
        hasDiffContent={hasDiffContent}
        canLoadDiff={Boolean(onLoadDiff)}
        shouldAutoLoadDiff={shouldAutoLoadDiff}
        loadError={loadError}
        isLoadingDiff={isLoadingDiff}
        onLoadDiff={loadDiff}
        hasOptedIntoLargeDiff={hasOptedIntoLargeDiff}
        onShowFullDiff={onShowFullDiff}
        diffViewMode={diffViewMode}
      />
    </div>
  );
};

export const DiffCardHeader = (props: DiffCardHeaderProps) => {
  const { diff, isExpanded = true, onToggleExpanded } = props;
  const filePath = resolveDiffFilePath(diff);
  const additions = diff.additions ?? 0;
  const deletions = diff.deletions ?? 0;
  const showStats = shouldShowDiffStats(filePath);
  const [isCopied, setIsCopied] = useState(false);
  const copyResetTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
      }
    };
  }, []);

  const copyFilePath = async () => {
    try {
      await navigator.clipboard.writeText(filePath);
      setIsCopied(true);
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
      }
      copyResetTimeoutRef.current = window.setTimeout(() => setIsCopied(false), 1200);
    } catch {
      setIsCopied(false);
    }
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: The button inside this header owns keyboard activation.
    <div
      className="pstdio-diff-card-header"
      data-testid="diff-card-header"
      data-expanded={isExpanded || undefined}
      onClick={() => onToggleExpanded?.()}
    >
      <Button
        aria-label={isExpanded ? "Collapse" : "Expand"}
        aria-expanded={isExpanded}
        data-variant="ghost"
        data-size="2xs"
        onClick={(event) => {
          event.stopPropagation();
          onToggleExpanded?.();
        }}
        data-icon-button=""
      >
        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </Button>

      <div
        className="pstdio-grid"
        style={{
          gridTemplateColumns: "minmax(0, max-content) auto",
          alignItems: "center",
          justifyContent: "start",
          gap: "var(--pstdio-space-xs)",
          minWidth: 0,
        }}
      >
        <div
          title={filePath}
          style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {diff.change === "renamed" && (
            <span>
              <span
                style={{
                  color: "var(--ui-muted-foreground)",
                  textDecoration: "line-through",
                  marginRight: "var(--pstdio-space-md)",
                }}
              >
                {diff.oldPath}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  verticalAlign: "middle",
                  marginRight: "var(--pstdio-space-md)",
                }}
              >
                <ChevronRight size={12} />
              </span>
              {diff.newPath}
            </span>
          )}
          {diff.change === "deleted" && <span className="pstdio-diff-deleted-path">{filePath}</span>}
          {diff.change !== "renamed" && diff.change !== "deleted" && <span>{filePath}</span>}
        </div>

        <div className="pstdio-diff-copy" data-copied={isCopied || undefined}>
          <Tooltip content={isCopied ? "Copied" : "Copy file path"}>
            <Button
              aria-label={isCopied ? "Copied" : "Copy file path"}
              data-variant="ghost"
              data-size="2xs"
              onClick={(event) => {
                event.stopPropagation();
                void copyFilePath();
              }}
              data-icon-button=""
            >
              {isCopied ? <Check size={12} /> : <Copy size={12} />}
            </Button>
          </Tooltip>
        </div>
      </div>

      {showStats ? (
        <div style={{ flexShrink: "0" }}>
          <DiffBubble variant="ghost" additions={additions} deletions={deletions} />
        </div>
      ) : null}
    </div>
  );
};
