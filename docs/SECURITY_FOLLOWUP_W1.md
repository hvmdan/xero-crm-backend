# Phase W1 security follow-up

Date: 2026-11-28.

## 1. API keys as system actors

Actual behavior: `/external/*` endpoints authenticate by API key, not by employee session. Keys are hashed, scoped, expirable and scope-bounded by the creator. They operate tenant-wide and are not subject to TEAM record visibility. This is intentional so integrations keep working. Implication: key compromise grants the key's scopes across the tenant. Public-release blocker: No, provided scope bounds and revocation remain enforced. Smallest safe correction later: optionally bind a key to `createdById` visibility via a new explicit field, not by changing current behavior.

## 2. Scheduled workflows

Actual behavior: scheduled executions have no employee actor and are explicit system actors. Intentional. Implication: they can affect any tenant record; this is required for unattended automation. Blocker: No. Documented limitation; no privilege expansion made.

## 3. Queue workers

Actual behavior: BullMQ processors run with system context; email/webhook/report/reminder jobs are not bound to the requesting employee's visibility. Intentional. Implication: jobs can operate on tenant records without per-user filtering. Blocker: No for public release; recommendation: carry an explicit actor/visibility snapshot in job payloads if per-user constraints become required.

## 4. Webhook handlers

Actual behavior: inbound webhook handlers resolve a tenant by phone number/subscription and use tenant-scoped secrets; they are system actors and not bound to employee visibility. Intentional. Signature verification was not bypassed. Blocker: No. Documented limitation.

## 5. Related-resource creation paths — FIXED

Actual behavior before this phase: read/list paths respected TEAM visibility, but creation paths for contacts, notes, tasks, activities, files, custom-field values, email links and WhatsApp links validated parent IDs with `tenantId` only. In TEAM mode, a user could therefore attach a record to a customer/lead/deal they could not view. This was a genuine cross-team authorization defect, not cross-tenant.

Correction: `visibleParentWhere()` in `src/common/visibility/visibility.util.ts` is now applied to parent-ID validation in all eight services; optional `user` parameters are supplied by controllers. A manual follow-up review found three remaining mutation gaps that the first regression did not cover: Activity `update`/`remove` and Note `remove` still ignored the user context. Those methods now use visibility-scoped `findOne`, and controllers pass the user. System actors (API-key/external and queue paths) pass no user and retain existing tenant-wide behavior. No new permission framework or database column was introduced.

Regression: `scripts/local-phase-w1-security.mjs` created two teams/users, enabled TEAM mode and verified that eight creation attempts, four update/delete attempts against invisible related records, and visible-record creation behave correctly: **19/19 PASS**.

## 6. Tenant-wide analytics

Actual behavior: analytics aggregate over tenant-wide data and do not apply TEAM visibility; they are aggregates, not record reads. Intentional for existing dashboards. Implication: a user with `analytics:read` can see totals spanning records they cannot open. Blocker: No for public release; recommendation: scope aggregates by the same visibility predicate in a later release if team-level reporting is required.

## 7. Queue enqueue with Redis unavailable — FIXED

Actual behavior before this review: `QueueService.add()` waited indefinitely when Redis was down, so `POST /users` (which enqueues a verification email) hung for the full client timeout. A live probe measured a 120-second abort with no response. Now `QueueService.assertReady()` fails fast with HTTP 503 when the Redis connection is not ready; `add`, `addDelayed` and `removeJob` all use it. Regression: three unit tests plus a live probe (`/users` returned 503 in 140 ms). This is a reliability fix, not a visibility change.

## Additional manual-review findings in item 5

The first regression covered creation paths. Manual review then found Activity `update`/`remove` and Note `remove` still ignored user context; these were fixed. Running the extended regression exposed a further defect in `relatedVisibilityWhere()`: it applied Customer owner/team fields to the `contact` relation, causing Prisma validation errors (HTTP 400) rather than 404. Relation mapping now uses Customer for `customer`, Lead for `lead`, Deal for `deal`, and nested customer visibility for `contact`. Regression: **19/19 PASS**.

## Conclusion

Four genuine defects were found and fixed with regression coverage: related-resource creation, related-resource mutation paths, contact-relation predicate mapping and queue fail-fast behavior. The other five Phase U items are intentional documented limitations. No system actor received additional privileges, and the existing visibility policy was not silently changed.
