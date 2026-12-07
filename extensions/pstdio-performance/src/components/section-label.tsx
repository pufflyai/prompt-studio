import "../performance.css";

export const SectionLabel = (props: { title: string; detail?: string }) => {
  const { title, detail } = props;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md, 0.5rem)",
        justifyContent: "space-between",
        paddingBottom: "var(--pstdio-space-xs)",
      }}
    >
      <span className="performance-section-label">{title}</span>
      {detail ? <span className="performance-caption performance-faint">{detail}</span> : null}
    </div>
  );
};
