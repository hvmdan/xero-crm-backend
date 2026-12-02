# Observability

Xero CRM ships three complementary signals out of the box: a health probe, Prometheus metrics and structured request logs with correlation ids. Everything is dependency-free so it works in any environment; wire it to your existing stack using the notes below.

## Liveness and readiness

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/health/live` | Process liveness. Always `200` while the process is running. |
| `GET /api/v1/health` | Readiness. Returns `200` when PostgreSQL and Redis respond, `503` otherwise. |

Both are public and excluded from throttling.

## Prometheus metrics

Scrape `GET /api/v1/metrics` (public, `text/plain; version=0.0.4`). Set `METRICS_ENABLED=false` to disable the endpoint. Restrict it at the network / reverse-proxy layer so only your monitoring system can reach it.

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| `http_requests_total` | counter | `method`, `route`, `status` | Requests processed, by normalized route and status. |
| `http_request_duration_seconds` | histogram | `method`, `route`, `le` | Request latency distribution. |
| `crm_queue_jobs` | gauge | `queue`, `state` | BullMQ job counts by queue and state (`waiting`, `active`, `completed`, `failed`, `delayed`, `paused`). |
| `process_uptime_seconds` | gauge | — | Process uptime. |
| `process_resident_memory_bytes` | gauge | — | Resident memory size. |

`crm_queue_jobs` is collected on scrape from Redis. When Redis is unavailable the gauges are simply omitted and the rest of the endpoint still responds.

Example Prometheus scrape config:

```yaml
scrape_configs:
  - job_name: xero-crm
    metrics_path: /api/v1/metrics
    static_configs:
      - targets: ['crm-api.internal:3000']
```

## Structured logging

By default (`NODE_ENV=production`) the API and worker emit one JSON object per line:

```json
{"timestamp":"2026-12-03T10:00:00.000Z","level":"log","context":"HTTP","message":"GET /api/v1/customers 200 12ms rid=6f4a... trace=4bf9..."}
```

Set `LOG_FORMAT=text` for the human-readable Nest format (the development default). The `context` field identifies the emitter and access-log lines include `rid=<request id>` and, when present, `trace=<trace id>`.

## Correlation and tracing

- Every request gets an `x-request-id` (honoring an inbound value) that is echoed back in the response header.
- An inbound W3C `traceparent` header is parsed and its trace id reflected as `x-trace-id` and in the access log, so traces line up when a proxy or OpenTelemetry Collector injects context.

To add full span tracing, install the OpenTelemetry Node SDK in the API and worker entry points (`src/main.ts`, `src/worker.ts`) and register it before `NestFactory.create`, e.g.:

```bash
npm install @opentelemetry/sdk-node @opentelemetry/auto-instrumentations-node
```

Then start the SDK (with an OTLP exporter) at the very top of each entry point, before any other import. The existing `traceparent` propagation and request log will automatically correlate with the emitted spans.

## Alerting starting points

- `http_request_duration_seconds` p95 above your latency budget.
- Any non-`2xx`/`3xx` `http_requests_total` increase for critical routes.
- `crm_queue_jobs{state="failed"}` rising, or `state="waiting"` growing without draining.
- Readiness returning `503` for more than a scrape interval.
