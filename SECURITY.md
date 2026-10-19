# Security Policy

Chonk stores donor PII, member records, and payment metadata. We take vulnerabilities
seriously and appreciate responsible disclosure.

## Reporting a vulnerability

**Do not open a public issue for a security vulnerability.** A public report tells
attackers how to exploit live self-hosted instances before operators can patch.

Instead, report privately through either channel:

1. **GitHub private vulnerability reporting** (preferred) — on the GitHub mirror, go to
   the **Security** tab → **Report a vulnerability**. This opens a private advisory only
   you and the maintainers can see.
2. **Email** — `security@gmtech.com`. Encrypt if you can; include enough detail to
   reproduce.

Please include:

- The affected component (API, worker, admin SPA, portal, MCP server, embed SDK, importer).
- Version / commit SHA and how it's deployed (docker-compose, Fly.io, other).
- Steps to reproduce, impact, and any proof-of-concept.

## What to expect

- **Acknowledgement** within 3 business days.
- An initial assessment and severity rating within 7 days.
- We'll keep you updated as we work on a fix and coordinate a disclosure date with you.
- With your permission, we'll credit you in the release notes and advisory.

## Scope

In scope: the code in this repository and the official reference deployment.

Out of scope: the public **demo instance** (`chonk-web.pages.dev` / `chonk-portal.pages.dev`)
is a throwaway environment that resets regularly and holds no real data — please don't run
automated scanners or load tests against it. Report the *class* of issue instead; we'll
verify it against a local build.

## Supported versions

Chonk is pre-1.0 and ships from `main`. Security fixes land on `main` and in the latest
tagged release. Self-hosters should track `main` or the newest tag until a formal LTS
policy exists.
