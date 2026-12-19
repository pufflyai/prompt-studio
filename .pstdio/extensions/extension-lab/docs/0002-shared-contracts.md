# Discover two data sources

This standalone [Extension Lab example](../examples/shared-contracts/setup.ts)
uses a host and SDK supporting extension API 0.6.7. Run these commands from
the repository root. Choose an empty disposable folder. The
setup script installs the staged SDK and its dependencies in each example.

```sh
bun run --cwd packages/sdk build
project=$(mktemp -d)
bun .pstdio/extensions/extension-lab/examples/shared-contracts/setup.ts "$project"
echo "$project"
```

Open the printed folder as a project. Enable the three example extensions.
Open **Release search**. Mail returns “Release notes” and Issues returns
“Release checklist”. Disable Mail in Extensions and return to the open page.
Only Issues remains. Disable Issues and the page shows “No sources enabled”.

The [contract](../examples/shared-contracts/contract.ts) belongs to the dashboard.
Each [provider](../examples/shared-contracts/provider.ts) implements it with
different data. The [consumer](../examples/shared-contracts/consumer.ts) grants
discovery for that contract and command execution. Its [webview](../examples/shared-contracts/results.ts)
repeats the search when the enabled sources change. The setup script creates
new directories and refuses to replace an existing example.

*Updated at: 2026-12-18*
