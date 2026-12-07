import { Badge } from "@pstdio/ui-core/components";
import { ImageViewer } from "@/components/image-viewer/image-viewer";
import type { Param } from "./param-editor.types";
import { ParamEditorControlItem } from "./param-editor-control-item";
import { ParamEditorReadOnlyValue } from "./param-editor-read-only-value";

interface ParamEditorReadOnlyFieldProps {
  param: Extract<Param, { type: "readOnly" }>;
  fullWidth?: boolean;
}

const formatPrimitive = (value: string | number | boolean | null) => {
  if (value === null || value === "") return "Not provided";
  return String(value);
};

const ReadOnlyContent = (props: Pick<ParamEditorReadOnlyFieldProps["param"], "value">) => {
  const { value } = props;

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <ParamEditorReadOnlyValue style={{ color: "var(--ui-muted-foreground)" }}>None</ParamEditorReadOnlyValue>;
    }

    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", flexWrap: "wrap" }}>
        {value.map((item, index) => (
          <Badge key={`${String(item)}-${index}`}>{formatPrimitive(item)}</Badge>
        ))}
      </div>
    );
  }

  if (typeof value === "object" && value !== null) {
    const images = value.type === "image" ? [{ src: value.src, alt: value.alt }] : value.images;
    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", flexWrap: "wrap" }}>
        {images.map((image, index) => (
          <ImageViewer key={`${image.src}-${image.alt}`} images={images} initialIndex={index}>
            <button
              type="button"
              aria-label={`View ${image.alt}`}
              style={{ cursor: "zoom-in", padding: 0, border: 0, borderRadius: "var(--ui-radius)", background: "none" }}
            >
              <img
                src={image.src}
                alt={image.alt}
                width={96}
                height={72}
                style={{
                  display: "block",
                  objectFit: "cover",
                  borderRadius: "var(--ui-radius)",
                  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
                }}
              />
            </button>
          </ImageViewer>
        ))}
      </div>
    );
  }

  if (typeof value === "boolean") {
    return <ParamEditorReadOnlyValue>{formatPrimitive(value)}</ParamEditorReadOnlyValue>;
  }

  return (
    <ParamEditorReadOnlyValue
      style={{ color: value === null || value === "" ? "var(--ui-muted-foreground)" : "var(--ui-foreground)" }}
    >
      {formatPrimitive(value)}
    </ParamEditorReadOnlyValue>
  );
};

export const ParamEditorReadOnlyField = (props: ParamEditorReadOnlyFieldProps) => {
  const { param, fullWidth } = props;

  return (
    <ParamEditorControlItem name={param.name} description={param.description} fullWidth={fullWidth}>
      <ReadOnlyContent value={param.value} />
    </ParamEditorControlItem>
  );
};
