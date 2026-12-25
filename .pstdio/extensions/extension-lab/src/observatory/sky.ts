/** A point on the sky: right ascension in hours and declination in degrees, as star catalogues give it. */
export interface SkyPoint {
  ra: number;
  dec: number;
}

const radians = Math.PI / 180;
/** The observatory stands at this latitude, on a clear night in late December. */
export const latitude = 52;
export const nightHours = 14;
/** The right ascension that is due south, by hours after 18:00. The sky turns once in a little under a day. */
export const siderealAt = (hour: number) => 23.3 + hour * 1.0027;
export const sun: SkyPoint = { ra: 18, dec: -23.4 };

/** Where a point stands for someone looking up: degrees above the horizon, and degrees from north through east. */
export const horizontal = ({ ra, dec }: SkyPoint, hour: number) => {
  const turn = (siderealAt(hour) - ra) * 15 * radians;
  const [sinDec, cosDec] = [Math.sin(dec * radians), Math.cos(dec * radians)];
  const [sinLat, cosLat] = [Math.sin(latitude * radians), Math.cos(latitude * radians)];
  const east = -cosDec * Math.sin(turn);
  const north = cosLat * sinDec - sinLat * cosDec * Math.cos(turn);
  const up = sinLat * sinDec + cosLat * cosDec * Math.cos(turn);
  return {
    altitude: Math.asin(up) / radians,
    azimuth: (Math.atan2(east, north) / radians + 360) % 360,
  };
};

const steps = Array.from({ length: nightHours * 12 + 1 }, (_, index) => index / 12);
/** The hours of this night when a point stands higher than `minimum`, or undefined when it never does. */
export const hoursAbove = (point: SkyPoint, minimum: number) => {
  const above = steps.filter((hour) => horizontal(point, hour).altitude >= minimum);
  return above.length ? { from: above[0]!, to: above.at(-1)! } : undefined;
};
export const highestHour = (point: SkyPoint) =>
  steps.reduce((best, hour) => (horizontal(point, hour).altitude > horizontal(point, best).altitude ? hour : best));

const compass = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
export const compassPoint = (azimuth: number) => compass[Math.round(azimuth / 45) % 8]!;
