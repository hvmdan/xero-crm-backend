# Releasing Xero CRM

This document defines the versioning and release process. The backend and frontend lay out as two repositories; release them **together** so the tagged pair always matches.

## Versioning

The project follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`):

- **MAJOR** — breaking API, schema or configuration changes.
- **MINOR** — backwards-compatible features.
- **PATCH** — backwards-compatible fixes and documentation.

`package.json` in both repositories carries the current version and must be kept in sync.

## Tag convention

Releases are cut with an annotated Git tag on `master`:

```text
v1.0.0
v1.1.0
v1.2.3
```

The tag must match the `package.json` `version` (with a `v` prefix). Pushing a matching tag triggers the `Release` workflow (`.github/workflows/release.yml`), which installs dependencies, builds the project and publishes a GitHub Release with auto-generated notes.

## Pre-release checklist

1. Ensure CI is green on `master` (build, unit tests, Prisma validation, migrations and E2E against PostgreSQL/Redis).
2. Confirm no uncommitted or unpushed changes exist.
3. Review `docs/RELEASE_CHECKLIST.md` and `docs/DEPLOYMENT.md`.
4. Update `CHANGELOG.md` — move items from **Unreleased** into the new version heading.
5. Bump the `version` field in `package.json` (backend and frontend) and commit.
6. Confirm database migrations are committed and run cleanly with `npm run prisma:migrate:deploy`.

## Cutting a release

```bash
# 1. On master, with a clean tree and everything pushed
git checkout master
git pull

# 2. Bump versions (edit package.json in both repos), then:
git commit -am "chore(release): v1.0.0"
git push

# 3. Tag and push the tag (triggers the Release workflow)
git tag -a v1.0.0 -m "Xero CRM v1.0.0"
git push origin v1.0.0
```

Repeat the tag step in the frontend repository so both sides share the same version.

## After the release

- Verify the GitHub Release was created and the build job passed.
- Announce the version and link to the release notes.
- Begin the next cycle by adding a fresh `## Unreleased` section at the top of `CHANGELOG.md`.

## Rollback

Releases are immutable. If a release is faulty, publish a new patch version that fixes it rather than moving the tag. If a tag was created by mistake, delete it before it is consumed:

```bash
git push origin :refs/tags/v1.0.0   # delete the remote tag
git tag -d v1.0.0                   # delete the local tag
```
