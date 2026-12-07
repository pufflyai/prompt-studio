export const ResourceLinkProgress = (props: { pending: boolean; unconfirmed: boolean }) => {
  if (!props.pending && !props.unconfirmed) return null;
  return (
    <p role="status" className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)" }}>
      {props.unconfirmed ? "A link change could not be confirmed." : "Saving link changes…"}
    </p>
  );
};
