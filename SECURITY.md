# Security Policy

## Supported versions

Security fixes are prepared on the latest `master` commit. No older releases are maintained yet; this project has not been publicly released.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting ("Security" tab -> "Report a vulnerability") on the repository where the issue was found. Do **not** open a public issue for a security vulnerability and do not disclose details publicly before a fix is available. No private email address is published for this project.

Include:

- Affected component and version/commit.
- Reproduction steps or proof of concept.
- Impact assessment.
- Any suggested mitigation.
- Whether the issue affects tenant isolation, authentication, authorization, file access, webhooks or secrets.

You should receive an acknowledgement once the report is triaged. Please allow time for a fix before disclosure.

## Scope

Report issues in authentication/sessions, RBAC, tenant isolation, record visibility, API keys, file upload/download, webhook signing/replay/SSRF, encryption at rest, trusted proxy/CORS and production config validation.

## Known limitations (not vulnerabilities to report as new)

These are documented, unresolved limitations, not hidden issues:

1. API keys, scheduled workflows, queue workers and webhook handlers act as tenant-wide system actors.
2. Some related-resource creation paths need stronger user-context enforcement.
3. Analytics remain tenant-wide aggregates.
4. Docker runtime is not verified.
5. Redis 6.2+ compatibility is not verified locally.
6. Real SMTP and Meta delivery are not verified.

## Secrets

Never include real credentials in issues, pull requests or documentation. Use placeholders and describe the affected variable name only.
