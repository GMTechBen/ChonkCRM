<!--
  Heads up: the GitHub repo is a read-only mirror of GitLab. GitHub PRs can't be merged here
  directly — a maintainer carries the change into GitLab. See CONTRIBUTING.md.
-->

## What & why

<!-- What does this change and what problem does it solve? Link the issue: Closes #123 -->

## How to test

<!-- Steps for a reviewer to verify. Include curl commands or UI steps. -->

## Checklist

- [ ] Tests pass in the golang container (`go test ./...`)
- [ ] `internal/db` regenerated + committed if I touched migrations/queries
- [ ] No cloud/provider SDK leaked into domain code (ports-and-adapters respected)
- [ ] Money handled as integer cents
- [ ] I agree to license this contribution under AGPL-3.0
