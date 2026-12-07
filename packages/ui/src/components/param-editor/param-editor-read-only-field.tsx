import { Badge, chakra, Image } from "@chakra-ui/react";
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
      return <ParamEditorReadOnlyValue color="fg.muted">None</ParamEditorReadOnlyValue>;
    }

    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", flexWrap: "wrap" }}>
        {value.map((item, index) => (
          <Badge key={`${String(item)}-${index}`} variant="subtle" colorPalette="gray">
            {formatPrimitive(item)}
          </Badge>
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
            <chakra.button type="button" aria-label={`View ${image.alt}`} cursor="zoom-in" borderRadius="sm">
              <Image
                src={image.src}
                alt={image.alt}
                width="96px"
                height="72px"
                borderRadius="sm"
                borderWidth="1px"
                borderColor="border.subtle"
                objectFit="cover"
              />
            </chakra.button>
          </ImageViewer>
        ))}
      </div>
    );
  }

  if (typeof value === "boolean") {
    return <ParamEditorReadOnlyValue>{formatPrimitive(value)}</ParamEditorReadOnlyValue>;
  }

  return (
    <ParamEditorReadOnlyValue color={value === null || value === "" ? "fg.muted" : "fg"}>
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
