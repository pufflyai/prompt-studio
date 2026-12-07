/** Keep both ends of an identity readable without pushing adjacent actions out of view. */
export const ExtensionIdentity = (props: { value: string }) => {
  const { value } = props;
  const split = Math.max(0, value.length - 16);
  return (
    <p
      title={value}
      className="dashboard-mono-caption"
      style={{ color: "var(--pstdio-fg-disabled)", display: "flex", minWidth: 0 }}
    >
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {value.slice(0, split)}
      </span>
      <span style={{ flexShrink: "0" }}>{value.slice(split)}</span>
    </p>
  );
};
