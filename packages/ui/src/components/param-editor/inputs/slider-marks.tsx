interface SliderMarksProps {
  count?: number;
}

// Evenly-spaced tick marks rendered under a slider track. Purely decorative.
export const SliderMarks = (props: SliderMarksProps) => {
  const { count } = props;
  if (!count || count < 2) return null;
  const positions = Array.from({ length: count }, (_, index) => index / (count - 1));

  return (
    <div
      className="pstdio-row"
      style={{ justifyContent: "space-between", marginTop: "var(--pstdio-space-2xs)" }}
      aria-hidden
    >
      {positions.map((position) => (
        <div
          key={position}
          style={{ width: "1px", height: "0.375rem", backgroundColor: "var(--pstdio-border-subtle)" }}
        />
      ))}
    </div>
  );
};
