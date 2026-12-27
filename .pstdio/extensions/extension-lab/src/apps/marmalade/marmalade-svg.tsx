import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { renderToStaticMarkup } from "react-dom/server";
import type { MarmaladeState } from "./marmalade.types";
import { marmaladeLayers } from "./marmalade-layers";
import { MarmaladeSvgArtwork } from "./marmalade-svg-artwork";

/** Export authored document coordinates; selection, zoom and pan belong only to the editor. */
const marmaladeSvg = (state: Pick<MarmaladeState, "document">, imageHref: string) =>
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={state.document.width}
      height={state.document.height}
      viewBox={`0 0 ${state.document.width} ${state.document.height}`}
    >
      <title>{state.document.title}</title>
      {state.document.background ? <rect width="100%" height="100%" fill={state.document.background} /> : null}
      {marmaladeLayers(state).map((layer) => (
        <g
          key={layer.id}
          opacity={layer.opacity}
          style={{ mixBlendMode: layer.blendMode }}
          transform={`translate(${layer.x} ${layer.y}) rotate(${layer.rotation ?? 0} ${layer.width / 2} ${layer.height / 2})`}
        >
          <MarmaladeSvgArtwork layer={layer} imageHref={imageHref} />
        </g>
      ))}
    </svg>,
  );

/** The complete drawing in one file, with the bundled photograph inside when a layer needs it. */
export const renderMarmaladeDocument = async (
  ctx: Pick<ExtensionContextBase, "packageFiles">,
  state: Pick<MarmaladeState, "document">,
) => {
  if (!marmaladeLayers(state).some((layer) => layer.kind === "image")) return marmaladeSvg(state, "");
  const bytes = await ctx.packageFiles.readBytes("assets/great-wave.jpg");
  return marmaladeSvg(state, `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`);
};
