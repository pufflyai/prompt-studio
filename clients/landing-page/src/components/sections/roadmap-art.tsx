import { useId } from "react";
import type { Stage } from "../../content/roadmap";

const palettes = {
  Now: ["#a5e1ed", "#e3fae7", "#76b9bc", "#308b91", "#155970", "#dbf6f1"],
  Next: ["#ffc393", "#fff0bc", "#eea872", "#e27e58", "#b94c38", "#ffecd3"],
  Later: ["#9689de", "#f5cef6", "#ad82d9", "#775bbb", "#493887", "#efe6ff"],
};
function Boat() {
  return (
    <>
      <path d="M142 99Q175 82 206 96L240 86 264 100 316 97 350 83 370 113H140" fill="#6db9c2" />
      <path d="M170 100H360V130H160Z" fill="#73c8d0" />
      <path d="M240 110h53m-35 5h24m-4-10h31M212 104h33" stroke="#dcfaf8" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M244 94L269 43V94Z" fill="#fffdf3" />
      <path d="M273 94V57L294 94Z" fill="#fa8153" />
      <path d="M242 97h54l-7 6h-40z" fill="#26446b" />
      <path d="M269 42v-6l-12 3z" fill="#f06440" />
      <path d="M311 125Q334 104 365 103V129Z" fill="#175970" />
    </>
  );
}
function Balloon() {
  return (
    <g transform="translate(269 38)">
      <path d="M-23 0a23 23 0 0 1 46 0c0 12-10 21-17 30H-6C-13 21-23 12-23 0" fill="#f2503e" />
      <path d="M0-23C-24-20-18 17-5 30H5C18 17 24-20 0-23" fill="#fff6d5" />
      <path d="M0-23C-8-20-6 15-2 30H2C6 15 8-20 0-23" fill="#ff8546" />
      <path d="M-6 30l2 7h8l2-7m-10 7v5h8v-5" fill="#874030" />
      <path d="M-54-4l-3 10m-3-7 9 4m93 9 6-7m-6 1 6 6" stroke="#fff4e0" strokeWidth="1.5" />
    </g>
  );
}
function Night() {
  return (
    <>
      <path d="M282 16a24 24 0 1 0 18 38 25 25 0 0 1-18-38Z" fill="#fff9cc" />
      {[
        [176, 23],
        [215, 45],
        [317, 25],
        [337, 51],
        [246, 20],
        [231, 65],
        [300, 68],
        [201, 12],
      ].map(([x, y]) => (
        <path key={x} transform={`translate(${x} ${y})`} d="M0-4 1-1 4 0 1 1 0 4-1 1-4 0-1-1Z" fill="#fff" />
      ))}
      <path d="M209 32l42-22-37 23Z" fill="#ffecd9" />
    </>
  );
}
export function Scenery({ stage }: { stage: Stage }) {
  const id = useId();
  const [sky, haze, far, mid, near, veil] = palettes[stage];
  return (
    <svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 360 124" preserveAspectRatio="xMaxYMid slice">
      <defs>
        <linearGradient id={`${id}sky`} x2="0" y2=".75">
          <stop stopColor={sky} />
          <stop offset="1" stopColor={haze} />
        </linearGradient>
        <linearGradient id={`${id}veil`}>
          <stop stopColor={veil} />
          <stop offset=".27" stopColor={veil} stopOpacity=".96" />
          <stop offset=".7" stopColor={veil} stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}grain`}>
          <feTurbulence baseFrequency=".7" numOctaves="3" type="fractalNoise" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
      </defs>
      <path d="M0 0h360v124H0Z" fill={`url(#${id}sky)`} />
      {stage === "Later" ? (
        <Night />
      ) : (
        <>
          <path
            d="M120 43q22-3 37-3c11-12 23-10 30-7 10-17 26-9 31 5l21 5zM300 29l8-2c10-11 20-9 25-2l27 4z"
            fill="#fff"
            opacity=".8"
          />
          {stage === "Now" && <circle cx="221" cy="61" r="20" fill="#ffbe58" />}
        </>
      )}
      <path d="M0 100 138 70 150 75 188 52 230 83 254 70 269 77 310 51 324 64 360 44V124H0Z" fill={far} />
      <path d="M0 95 109 74 157 93 183 74 211 81 263 102 295 91 330 68 360 77V124H0Z" fill={mid} />
      <path d="M0 104Q145 91 212 112T360 89V124H0Z" fill={near} />
      {stage === "Now" && <Boat />}
      {stage === "Next" && <Balloon />}
      <rect width="360" height="124" fill={`url(#${id}veil)`} />
      <rect width="360" height="124" filter={`url(#${id}grain)`} opacity=".22" />
    </svg>
  );
}
