/** The same seed always gives the same numbers, so the sky and the hills look alike on every visit. */
export const seededRandom = (seed: number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const corner = (x: number, y: number, z: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return value - Math.floor(value);
};
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const smooth = (value: number) => value * value * (3 - 2 * value);

const noise = (x: number, y: number, z: number) => {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [smooth(x - ix), smooth(y - iy), smooth(z - iz)];
  const edge = (dy: number, dz: number) => mix(corner(ix, iy + dy, iz + dz), corner(ix + 1, iy + dy, iz + dz), fx);
  return mix(mix(edge(0, 0), edge(1, 0), fy), mix(edge(0, 1), edge(1, 1), fy), fz);
};
/** Clouds: four layers of noise, each finer and fainter than the last. Between 0 and 1. */
export const cloudNoise = (x: number, y: number, z: number) =>
  [1, 2.1, 4.3, 8.7].reduce((sum, scale, layer) => sum + noise(x * scale, y * scale, z * scale) / 2 ** (layer + 1), 0);
