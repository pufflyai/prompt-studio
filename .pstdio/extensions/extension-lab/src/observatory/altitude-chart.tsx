import { Box } from "@chakra-ui/react";
import { altitudeAt, clockTime, nightHours, type SkyTarget } from "./data";

const width = 280;
const top = 90;
const steps = 56;

/** The target's height above the horizon through the night. The dashed line marks usable height, 30 degrees. */
export const AltitudeChart = ({ target, height, axis }: { target: SkyTarget; height: string; axis?: boolean }) => {
  const x = (hour: number) => (hour / nightHours) * width;
  const y = (altitude: number) => top - altitude;
  const curve = Array.from({ length: steps + 1 }, (_, step) => (step / steps) * nightHours)
    .map((hour) => `${x(hour).toFixed(1)},${y(altitudeAt(target, hour)).toFixed(1)}`)
    .join(" ");
  return (
    <Box color="blue.fg" w="full">
      <svg
        viewBox={`0 0 ${width} ${top}`}
        preserveAspectRatio="none"
        style={{ width: "100%", height, display: "block" }}
        role="img"
        aria-label={`${target.name} is highest at ${clockTime(target.transit)}, ${target.peakAltitude} degrees`}
      >
        <polygon points={`0,${top} ${curve} ${width},${top}`} fill="currentColor" opacity="0.14" />
        <polyline points={curve} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <line
          x1="0"
          x2={width}
          y1={y(30)}
          y2={y(30)}
          stroke="currentColor"
          strokeDasharray="3 4"
          opacity="0.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {axis ? (
        <Box display="flex" justifyContent="space-between" color="fg.muted" textStyle="label/S/regular" pt="xs">
          {[0, 3.5, 7, 10.5, 14].map((hour) => (
            <span key={hour}>{clockTime(hour)}</span>
          ))}
        </Box>
      ) : null}
    </Box>
  );
};
