import greatWave from "../../../assets/great-wave.jpg";
import type { MarmaladeLayer } from "./marmalade.types";
import { MarmaladeSvgArtwork } from "./marmalade-svg-artwork";

const greatWaveImage = new URL(greatWave, import.meta.url).href;

export const MarmaladeArtwork = (props: { layer: MarmaladeLayer }) => (
  <MarmaladeSvgArtwork layer={props.layer} imageHref={greatWaveImage} />
);
