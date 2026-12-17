# Contributing to LumoPage

Thank you for contributing to LumoPage. Keep changes focused and consistent with the existing
architecture.

## Before you start

- Read [AGENTS.md](../AGENTS.md) for runtime boundaries, project conventions, and security rules.
- Use Node.js 22 or newer and install the locked dependencies with `npm ci`.
- Discuss file deletion or renaming, manifest/build changes, and cross-adapter changes before
  starting them.
- Never include real credentials, tokens, cookies, private conversations, or user content in code,
  fixtures, logs, screenshots, or issue reports.

## Making changes

- Keep pull requests limited to a clear purpose and avoid unrelated cleanup.
- Follow the existing Preact, ES module, localization, and formatting conventions.
- Add tests at the narrowest stable boundary when changing behavior.
- Update relevant documentation without adding unverified store, repository, or support links.

## Validation

For runtime, code, or configuration changes, run:

```bash
npm run pretty
npm run lint
npm test
npm run build
```

Inspect the expected artifacts and manually smoke-test the affected extension surfaces by loading
`build/chromium/` as an unpacked extension. Documentation-only changes do not require a build or
browser smoke test; note that validation was skipped for this reason in the pull request.

## Reporting issues

Use the bug report or feature request template. Include reproduction steps, expected and actual
behavior, browser and extension versions, and relevant logs with sensitive values removed.
