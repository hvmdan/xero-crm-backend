# Authentication

## Passwords and sessions

- Passwords are hashed with bcrypt (`BCRYPT_ROUNDS`).
- Login issues a short-lived JWT access token and a rotating refresh token.
- Sessions are persisted server-side; JWT validation re-reads the user, session, tenant status and role permissions on every request.
- Refresh-token reuse revokes the whole session family and is audited.
- Logout revokes the current session/token pair; logout-all revokes every session.

## Email verification

New users must consume an email verification token before accessing data routes. With `MAIL_DRIVER=json`, messages are written locally instead of sent. A resend endpoint exists for development. A broken SMTP configuration can block onboarding; use JSON transport locally.

## Two-factor authentication

TOTP secrets are stored server-side and confirmed before 2FA is enabled. Enabling 2FA again does not overwrite an existing secret. Six recovery codes are hashed, single-use and regenerated after password+TOTP verification. Failed TOTP/recovery attempts count toward the same lockout as password failures.

## API keys

API keys are created through `/api-keys`, returned in plaintext once and stored only as SHA-256 hashes. They are scoped; `x-api-key` authenticates `/external` endpoints. A creator cannot grant scopes they do not hold; `*:*`/`*` requires an administrator.

## Frontend token handling

The SPA keeps access tokens in memory only. A full page reload requires re-login. Refresh and retry are handled by the API client. This is deliberate and avoids persistent token storage in browsers.

## Configuration

JWT secrets must be >=32 characters, distinct, and differ from known development defaults. Production validation rejects weak/example values. See [CONFIGURATION.md](CONFIGURATION.md).
