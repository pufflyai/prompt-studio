// Decorative record artwork adapted from the UI Core showcase, expressed as SVG assets.
const sleeves = [
  { paper: "#a2c6aa", ink: "#15564f" },
  { paper: "#c7a6dd", ink: "#562956" },
  { paper: "#e8bc83", ink: "#ae4534" },
  { paper: "#adcfdb", ink: "#224660" },
  { paper: "#f0bba9", ink: "#973f56" },
];

export const RecordSleeve = (props: { index: number; album: string }) => {
  const { index, album } = props;
  const { paper, ink } = sleeves[index % sleeves.length];
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" width="100%" height="100%">
      <rect width="100" height="100" fill={paper} />
      <g transform="rotate(-24 50 30)" fill="none" stroke={ink} strokeWidth="3">
        {Array.from({ length: 14 }, (_, ring) => (
          <ellipse key={ring} cx="50" cy="30" rx={10 + ring * 6} ry={5 + ring * 4} />
        ))}
      </g>
      <rect y="62" width="100" height="38" fill={paper} />
      <text x="8" y="80" fill={ink} fontFamily="Georgia, serif" fontWeight="bold" fontSize="16">
        {album}
      </text>
      <text x="8" y="93" fill={ink} fontFamily="monospace" fontSize="5">
        BB / 00{index + 1}
      </text>
    </svg>
  );
};

export const RecordPoster = () => (
  <svg aria-hidden="true" viewBox="0 0 100 100" width="100%" height="100%">
    <rect width="100" height="100" fill="#edb954" />
    <g transform="rotate(-25 65 50)" fill="none" strokeWidth="4">
      {Array.from({ length: 20 }, (_, ring) => (
        <ellipse
          key={ring}
          cx="65"
          cy="50"
          rx={10 + ring * 5}
          ry={8 + ring * 4}
          stroke={["#d44657", "#f4956c", "#563656"][ring % 3]}
        />
      ))}
    </g>
    <rect x="6" y="6" width="86" height="42" fill="#edb954" />
    <g fill="#352549" fontFamily="sans-serif" fontWeight="bold" fontSize="21">
      <text x="8" y="26">
        LAZY
      </text>
      <text x="8" y="46">
        SUNDAY
      </text>
    </g>
    <text x="8" y="92" fill="#352549" fontFamily="monospace" fontWeight="bold" fontSize="5">
      VOL. 01
    </text>
  </svg>
);
