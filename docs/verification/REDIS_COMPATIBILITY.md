# Redis 6.2+ compatibility verification

**Status: NOT VERIFIED**

Date: 2026-11-28.

## Requirement

The installed BullMQ version is `5.81.6`. BullMQ documents Redis 6.2 or newer as the supported Redis backend. The available local Redis is `5.0.14.1`, which emits a compatibility warning and is not a supported verification target.

## Attempted provisioning

A disposable Redis 7.2.5 instance was attempted with `redis-memory-server` (installed in a temporary directory, not added to project dependencies):

```bash
node -e "const {RedisMemoryServer}=require('<temp>/node_modules/redis-memory-server'); ... RedisMemoryServer.create({instance:{port:6381},binary:{version:'7.2.5'}})"
```

The process did not yield a listening Redis server; `redis-cli -p 6381 info server` returned `ECONNREFUSED`. A prior attempt in Phase S also stalled. No Redis 6.2+ server was obtained.

## Tested on Redis 5 (not compatibility evidence)

On Redis 5.0.14.1, local disposable checks previously passed for email JSON transport, report generation, webhook delivery/retry, workflow execution/retry, reminders and backup/restore. These demonstrate application behavior on the available local server but **do not verify BullMQ's stated Redis compatibility floor**.

## Not verified on Redis 6.2+

Connection/authentication, queue creation, job insertion, processing, retries, failed jobs, delayed jobs, worker reconnection, interruption/recovery and application health behavior under a supported Redis version.

## Required next action

Run the existing `local-phase-s-queue.mjs`, `local-phase-t-security.mjs` and E2E suites against a disposable Redis 6.2+ instance and record results.
