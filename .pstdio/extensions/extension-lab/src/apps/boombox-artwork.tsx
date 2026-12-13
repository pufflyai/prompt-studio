import { useId } from "react";

// Record artwork from the UI Core showcase (boombox.css). The CSS repeating radial gradients are
// reproduced as SVG gradients with `spreadMethod="repeat"`, so sleeves stay image content that
// scales with their box instead of local CSS.
// Global type styles outrank SVG presentation attributes, so artwork lettering sets its type inline.
const albumType = { fontFamily: "Georgia, serif", fontWeight: 700, fontSize: 18, letterSpacing: -1.44 };
const catalogType = { fontFamily: "monospace", fontWeight: 600, fontSize: 5, letterSpacing: 0.4 };
const posterType = { fontFamily: "Onest, sans-serif", fontWeight: 700, fontSize: 21, letterSpacing: -1.9 };
const sleeves = [
  { paper: "#a2c6aa", ink: "#15564f" },
  { paper: "#c7a6dd", ink: "#562956" },
  { paper: "#e8bc83", ink: "#ae4534" },
  { paper: "#adcfdb", ink: "#224660" },
  { paper: "#f0bba9", ink: "#973f56" },
];

interface RecordSleeveProps {
  index: number;
  album: string;
}

export const RecordSleeve = (props: RecordSleeveProps) => {
  const { index, album } = props;
  const id = useId();
  const { paper, ink } = sleeves[index % sleeves.length];
  const [first, ...rest] = album.split(" ");
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" width="100%" height="100%" display="block">
      <defs>
        <radialGradient
          id={id}
          gradientUnits="userSpaceOnUse"
          cx="60"
          cy="42.4"
          r="7.97"
          spreadMethod="repeat"
          gradientTransform="translate(60 42.4) scale(0.781 1) translate(-60 -42.4)"
        >
          <stop offset="0" stopColor={ink} stopOpacity="0" />
          <stop offset="0.625" stopColor={ink} stopOpacity="0" />
          <stop offset="0.6875" stopColor={ink} />
          <stop offset="1" stopColor={ink} />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill={paper} />
      <ellipse cx="60" cy="16" rx="55" ry="44" fill={`url(#${id})`} transform="rotate(-24 60 16)" />
      <g fill={ink} style={albumType}>
        <text x="8" y="64">
          {first}
        </text>
        <text x="8" y="79">
          {rest.join(" ")}
        </text>
      </g>
      <text x="8" y="92" fill={ink} style={catalogType}>
        BB / 00{index + 1}
      </text>
    </svg>
  );
};

export const RecordPoster = () => {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" width="100%" height="100%" display="block">
      <defs>
        <radialGradient
          id={id}
          gradientUnits="userSpaceOnUse"
          cx="94.4"
          cy="44"
          r="10.1"
          spreadMethod="repeat"
          gradientTransform="translate(94.4 44) scale(1 0.784) translate(-94.4 -44)"
        >
          <stop offset="0" stopColor="#d44657" />
          <stop offset="0.4" stopColor="#d44657" />
          <stop offset="0.45" stopColor="#f4956c" />
          <stop offset="0.7" stopColor="#f4956c" />
          <stop offset="0.75" stopColor="#563656" />
          <stop offset="1" stopColor="#563656" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="#edb954" />
      <rect x="23" y="-12" width="119" height="112" fill={`url(#${id})`} transform="rotate(-25 82.5 44)" />
      <rect x="8" y="9" width="84" height="40" fill="#edb954" />
      <g fill="#352549" style={posterType}>
        <text x="10" y="27">
          LAZY
        </text>
        <text x="10" y="45">
          SUNDAY
        </text>
      </g>
      <text x="8" y="93" fill="#352549" style={catalogType}>
        VOL. 01
      </text>
    </svg>
  );
};
