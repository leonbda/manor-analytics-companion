# Contributing

Use a separate branch and synthetic fixtures. On Windows with Node.js 24 and Chrome or Edge, run the following from the root.

```powershell
npm.cmd ci --prefix dashboard --ignore-scripts
npm.cmd run test:regression --prefix dashboard
```

Inspect the screenshots in .work locally. For a bug, describe versions, reproduction steps, expected behavior and actual behavior. Review and redact diagnostics before sharing. Never include a save, raw export, user path, log or database.

Keep changes focused. Document dependencies, authorship, test results and recovery steps. Maintainers should reproduce reports in isolation, check permissions and privacy, then review the diff and tests before merging. Never run incoming code on a personal game installation.
