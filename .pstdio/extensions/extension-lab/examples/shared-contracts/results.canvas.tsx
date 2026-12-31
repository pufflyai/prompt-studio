export default {
  title: "Extensions/Extension Lab/Shared contracts",
  controls: { mail: { type: "boolean" }, issues: { type: "boolean" } },
  args: { mail: true, issues: true },
};

export const ReleaseSearch = ({ mail, issues }: { mail: boolean; issues: boolean }) => (
  <div role="status">
    {issues && <p>Issues — Release checklist</p>}
    {mail && <p>Mail — Release notes</p>}
    {!issues && !mail && <p>No sources enabled</p>}
  </div>
);
