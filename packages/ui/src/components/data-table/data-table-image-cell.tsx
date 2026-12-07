import type { DataTableRendererImageItem, DataTableRendererImageOptions } from "@pstdio/sdk/extensions";
import { ImageOff } from "lucide-react";
import { dataTableImageText, readDataTableImageValue } from "pstdio-api-contracts/collections";
import { useState } from "react";
import { HighlightedText } from "../collection-view/highlighted-text";
import { ImageViewer } from "../image-viewer/image-viewer";

const MAX_VISIBLE_IMAGES = 3;
// Thumbnails fill the row, so Compact, Comfortable and Tall rows show growing previews.
const THUMBNAIL_SIZE = "calc(var(--table-row-height, 28px) - 8px)";
// Gallery thumbnails overlap by about half, so three thumbnails and "+N" fit a normal column.
const GALLERY_OVERLAP = `calc(${THUMBNAIL_SIZE} * -0.5)`;

interface ThumbnailProps {
  image: DataTableRendererImageItem;
  renderer: DataTableRendererImageOptions;
}

const Thumbnail = (props: ThumbnailProps) => {
  const { image, renderer } = props;
  const [failed, setFailed] = useState(false);
  const shape = renderer.shape === "circle" ? "circle" : undefined;
  const dimensions = { width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE };
  if (failed) {
    return (
      <span
        className="pstdio-table-image pstdio-table-image-failed"
        data-shape={shape}
        style={dimensions}
        title={image.alt ? `${image.alt} could not be loaded` : "Image could not be loaded"}
      >
        <ImageOff size={12} aria-hidden />
      </span>
    );
  }
  return (
    <img
      src={image.src}
      alt={image.alt ?? ""}
      className="pstdio-table-image"
      data-shape={shape}
      style={{ ...dimensions, objectFit: renderer.fit ?? "cover" }}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};

interface DataTableImageCellProps {
  columnLabel: string;
  renderer: DataTableRendererImageOptions;
  value: unknown;
  search?: string;
}

const stopRowActivation = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** Thumbnails for an image column. Clicking opens the shared image viewer without activating the row. */
export const DataTableImageCell = (props: DataTableImageCellProps) => {
  const { columnLabel, renderer, value, search = "" } = props;
  const images = readDataTableImageValue(value);
  if (images.length === 0) {
    return <span style={{ color: "var(--pstdio-fg-disabled)" }}>—</span>;
  }
  const visible = images.slice(0, MAX_VISIBLE_IMAGES);
  const hiddenCount = images.length - visible.length;
  const label = images[0]?.alt;

  return (
    <ImageViewer images={images}>
      <button
        type="button"
        aria-label={`View ${columnLabel}: ${dataTableImageText(value) || "image"}`}
        className="pstdio-table-image-trigger"
        onClick={stopRowActivation}
      >
        <div className="pstdio-row" style={{ gap: 0, minWidth: 0, flexShrink: "1" }}>
          {visible.map((image, index) => (
            <span
              key={`${image.src}-${index}`}
              className="pstdio-table-image-item"
              data-shape={renderer.shape === "circle" ? "circle" : undefined}
              style={{ zIndex: MAX_VISIBLE_IMAGES - index, marginInlineStart: index === 0 ? 0 : GALLERY_OVERLAP }}
            >
              <Thumbnail image={image} renderer={renderer} />
              {/* The first thumbnail is never covered, so its "+N" stays visible in narrow columns. */}
              {index === 0 && hiddenCount > 0 ? <span className="pstdio-table-image-count">+{hiddenCount}</span> : null}
            </span>
          ))}
        </div>
        {renderer.showLabel && label ? (
          <span className="pstdio-table-header-caption">
            <HighlightedText text={label} query={search} />
          </span>
        ) : null}
      </button>
    </ImageViewer>
  );
};
