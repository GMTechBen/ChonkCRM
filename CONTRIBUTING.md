# Contributing to Chonk

Thanks for helping build an open, modern successor to CiviCRM. This guide covers how to
**try it, report bugs, request features, and submit code.**

## Where things live

- **Code (primary):** GitLab — `gitlab.com/gmtech1/chonkcrm`. CI/CD and deploys run here.
- **Community (issues, discussions, mirror):** GitHub — `github.com/gmtech/chonk`.
  File bugs and feature requests here, where most contributors are.

> The GitHub repo is a **read-only mirror** of the GitLab source, so code history flows
> GitLab → GitHub. You can still open issues and discussions on GitHub freely. For code
> contributions, see [Submitting changes](#submitting-changes) below.

## Trying it before you file anything

- **Public demo** — click around in seconds: admin at <https://chonk-web.pages.dev>,
  member portal at <https://chonk-portal.pages.dev>. Login `admin@chonk.local` /
  `REDACTED`. **This is a shared, resettable sandbox — never enter real personal data.**
- **Run it locally** — `make up && make seed`, then open <http://localhost:8080/docs>.
  Full steps in the [README](README.md) and [ONBOARDING.md](ONBOARDING.md).

Reproducing on a **local build** before reporting helps us a lot — the demo can lag the
latest `main`.

## Reporting bugs

Open a **Bug report** issue on GitHub and fill in the template. The two things that make a
bug actionable:

1. **Version / commit SHA** and **how you're running it** (demo, docker-compose, Fly, other).
2. **Exact steps**, what you expected, and what actually happened — plus logs if you have them.

For anything security-sensitive (auth bypass, data exposure, payment handling), **do not
open a public issue** — follow [SECURITY.md](SECURITY.md) instead.

## Requesting features

Start a **GitHub Discussion** under *Ideas* for anything open-ended ("it would be great
if…"). Once an idea is scoped and has rough agreement, a maintainer promotes it to a
tracked **Feature request** issue. This keeps brainstorming out of the bug queue.

## Submitting changes

Because GitHub is a mirror, there are two paths:

- **Preferred:** request access to GitLab and open a **Merge Request** there against `main`.
- **No GitLab access?** Open a PR on the GitHub mirror or attach a patch to your issue, and
  a maintainer will carry it over. (The mirror's `main` is overwritten on each sync, so
  GitHub PRs can't be merged directly on GitHub.)

Before you start non-trivial work, open an issue so we can agree on the approach.

### Ground rules (from [CLAUDE.md](CLAUDE.md))

- **Clean-slate schema** — don't replicate CiviCRM's data model. Every migrated row carries
  `legacy_civi_id` + `legacy_table` for idempotent re-imports.
- **Ports-and-adapters** — domain logic imports only `internal/platform/ports`. Never leak a
  cloud/provider SDK into domain code.
- **Money is integer cents** everywhere. Custom fields live in the `custom` JSONB column.
- **Local-first** — the whole stack must keep running via docker-compose with zero cloud deps.

### Dev workflow

Host Go is old, so **build/test in the container**:

```bash
docker run --rm -v "$PWD":/src -w /src -v chonk-gomod:/go/pkg/mod \
  golang:1.25-alpine sh -c 'go test ./...'
```

If you change the schema, follow the **mandatory migration + sqlc sequence** in
[CLAUDE.md](CLAUDE.md#migrations--sqlc-mandatory-sequence): write the goose migration, apply
it, regenerate sqlc, and **commit `internal/db`** (CI fails on stale generated code).

### Pull/merge request checklist

- [ ] Tests pass in the golang container (`go test ./...`).
- [ ] New DB-free logic is in pure, testable functions (see `rfmScore`, `buildFilter`).
- [ ] `internal/db` regenerated and committed if queries/migrations changed.
- [ ] Commit messages explain the *why*; reference the issue number.
- [ ] You agree to license your contribution under the project's [AGPL-3.0](LICENSE).

## Code of conduct

Participation is governed by our [Code of Conduct](CODE_OF_CONDUCT.md). Be kind.

## License

Chonk is licensed under **AGPL-3.0**. By contributing, you agree your contributions are
licensed under the same terms. Notably, AGPL means anyone who runs a modified version as a
network service must make their source available — keep that in mind when building on top.
