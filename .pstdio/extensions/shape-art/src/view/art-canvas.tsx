import { Box, Spinner } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import type { Recipe } from "../art/recipe";
import { renderPiece } from "../art/render";

interface ArtCanvasProps {
  recipe: Recipe;
  label: string;
  thumbnail?: boolean;
}

// Yield to input and paint between thumbnails. Unmounted galleries cancel their pending paints.
const queue = new Set<() => void>();
let scheduled = false;
const next = () => {
  const paint = queue.values().next().value;
  if (!paint) {
    scheduled = false;
    return;
  }
  queue.delete(paint);
  requestAnimationFrame(next);
  paint();
};

export const ArtCanvas = ({ recipe, label, thumbnail }: ArtCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [painting, setPainting] = useState(true);
  const key = JSON.stringify(recipe);
  useEffect(() => {
    const current: Recipe = JSON.parse(key);
    setPainting(true);
    const paint = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const limit = thumbnail ? 240 * 150 : 1400 * 800;
      const scale = Math.min(1, Math.sqrt(limit / (current.width * current.height)));
      const { width, height, pixels } = renderPiece(current, scale);
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
      setPainting(false);
    };
    if (!thumbnail) {
      const timer = setTimeout(paint, 50);
      return () => clearTimeout(timer);
    }
    queue.add(paint);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(next);
    }
    return () => {
      queue.delete(paint);
    };
  }, [key, thumbnail]);

  return (
    <Box position="relative" w="full" h="full" minH="0" minW="0">
      <Box position="absolute" inset="0" display="flex" alignItems="center" justifyContent="center">
        <Box asChild w="full" h="full" objectFit="contain" opacity={painting ? 0.4 : 1}>
          <canvas ref={canvasRef} aria-label={label} />
        </Box>
      </Box>
      {painting ? <Spinner position="absolute" top="sm" right="sm" size="sm" color="fg.muted" /> : null}
    </Box>
  );
};
