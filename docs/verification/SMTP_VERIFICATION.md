# SMTP verification

**Status: VERIFIED (local disposable SMTP only)**

Date: 2026-11-28.

## Scope

No external email-provider credentials were available. A disposable local SMTP receiver was used instead. This verifies application SMTP behavior, not delivery by a real provider or inbox placement.

## Setup

- Temporary npm package `smtp-server@3.21.7`, installed outside the repositories.
- Local receiver on `127.0.0.1:2525`, requiring test credentials and logging only envelope addresses/message size to a temporary JSONL file.
- Dedicated API on port 3006 and worker using `REDIS_DB=6`, `MAIL_DRIVER=smtp`, `MAIL_HOST=127.0.0.1`, valid test credentials.
- Second dedicated API/worker on port 3007 with `REDIS_DB=7` and deliberately wrong credentials.
- Disposable customer records and `example.invalid` recipients only.

## Commands / checks

`node scripts/_phase-w1-smtp-verify.mjs` exercised:

1. API login and disposable customer creation.
2. Email queued with `customerId`.
3. Poll status until `SENT`; verify local SMTP receiver captured the envelope and message size.
4. Verify the email appears in the customer's communication history.
5. Queue an email with invalid credentials on the second API; poll until `FAILED`.
6. Confirm the persisted error does not contain the password.

## Result

`Local SMTP verification: 10/10 passed.`

Confirmed: SMTP connection, authentication, send, `SENT` status, local receipt, customer-history linkage, invalid-credential rejection, `FAILED` status and no password leakage in the stored error.

Connection-timeout tuning was not separately measured; Nodemailer timeout settings were reviewed in code. Real SMTP provider delivery, TLS with a trusted certificate and delivery-status callbacks remain untested.
