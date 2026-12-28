import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cliInstallScript, cliRemoveScript } from "../cli/cli-link";
import { debianReceipt, debianResources, debianState } from "../runtime/debian-sidecar";

// Configure covers first installation and upgrades. Never execute package code as root.
const verifyDebianSidecar = `(
  export LC_ALL=C
  install -d -m 0755 '${debianState}'
  receipt='${debianReceipt}'
  rm -f -- "$receipt"
  cd '${debianResources}/bin'
  identity() {
    # Numeric seconds are rounded by uutils. Both implementations retain nanoseconds in UTC calendar fields.
    TZ=UTC0 stat --printf='%d:%i:%s:%y:%z\\n' pstdio pstdio.manifest.json
  }
  before=$(identity)
  checksums=$(sha256sum pstdio pstdio.manifest.json)
  expected=$(cat pstdio.sha256)
  after=$(identity)
  if [ "$before" != "$after" ] || [ "$checksums" != "$expected" ]; then
    echo "Prompt Studio runtime verification failed." >&2
    exit 1
  fi
  tmp=$(mktemp "$receipt.XXXXXXXX")
  trap 'rm -f -- "$tmp"' EXIT
  printf '%s\\n%s\\n' "$checksums" "$after" >"$tmp"
  chmod 0644 "$tmp"
  mv -fT -- "$tmp" "$receipt"
)
`;

export const writeCliInstallScripts = (directory: string) => {
  const deb = join(directory, "debian");
  mkdirSync(deb, { recursive: true });
  const debPaths = { binary: join(debianResources, "bin/pstdio"), command: "/usr/bin/pst" };
  const write = (path: string, script: string) => writeFileSync(path, `#!/bin/sh\nset -eu\n${script}`, { mode: 0o755 });
  write(
    join(deb, "postinst"),
    `if [ "$1" = configure ]; then\n${cliRemoveScript(debPaths)}${verifyDebianSidecar}${cliInstallScript(debPaths)}fi\n`,
  );
  write(
    join(deb, "postrm"),
    `case "$1" in remove|purge)
${cliRemoveScript(debPaths)}rm -f -- '${debianReceipt}'
if [ -d '${debianState}' ]; then rmdir --ignore-fail-on-non-empty -- '${debianState}'; fi
;;
esac
`,
  );
  return deb;
};
