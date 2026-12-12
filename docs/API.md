# Blackbox API

Error payloads across all endpoints use:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation",
    "details": null
  }
}
```

## Health

### `GET /api/health`

Verifies live database connectivity by pinging MongoDB.

- **200 OK**:

```json
{
  "status": "ok",
  "database": "connected",
  "uptimeSec": 12
}
```

- **503 Service Unavailable**: Returned with `code: "DATABASE_UNAVAILABLE"` when MongoDB is disconnected or unreachable.

## Services

Write routes (`POST`, `PATCH`, `DELETE`) require header `x-admin-key` matching `ADMIN_KEY`.

### `GET /api/services`

Lists all monitored services sorted with `down` and `failing` services first, then alphabetically, including up to the trailing 20 `recentChecks` per service.

With `?view=overview`, the dashboard receives the last 30 minutes of history in a single response. Each service includes up to 360 recent checks in `recentChecks` and 200 deployments in `recentDeploys`, each in chronological order.

### `POST /api/services` (admin)

Creates a monitored service after validating input (`10 <= intervalSec <= 3600`, `100 <= timeoutMs < intervalSec * 1000`, `100 <= expectedStatus <= 599`) and checking the URL against SSRF rules.

### `GET /api/services/:id`

Returns a single monitored service (`400 INVALID_ID` on malformed ID, `404 SERVICE_NOT_FOUND` if missing).

### `PATCH /api/services/:id` (admin)

An overlapping configuration change can return `409 SERVICE_CHANGED`. Reload the service and review the latest values before retrying. Changes to URL, expected status, timeout or interval schedule a fresh check.

Partially updates service fields while preserving `timeoutMs < intervalSec * 1000` against existing stored values and re-validating any updated URL.

### `DELETE /api/services/:id` (admin)

Deletes a service and its recorded checks.

### `GET /api/services/:id/checks?from&to`

Returns check results for the service within `[from, to]` (defaults to the trailing 24 hours), sorted ascending by `at`.

### `GET /api/services/:id/deploys?from&to`

Returns deploy records for the service within `[from, to]` (defaults to the trailing 24 hours), sorted ascending by `deployedAt`.

## Incidents

### `GET /api/incidents`

Lists incidents ordered with `open` incidents first and newest `startedAt` first. Supports optional `?status=open|resolved`, `?serviceId=<id>`, and `?limit=1..100`.

### `GET /api/incidents/:id`

Returns a single incident (`400 INVALID_ID` on malformed ID, `404 INCIDENT_NOT_FOUND` if missing) with its service summary (`null` if deleted), plus `suspectDeploy` and `precedingDeploys` computed on read across `[startedAt - 30m, startedAt]`.

### `GET /api/incidents/:id/replay`

Returns the reconstructed replay payload for `[startedAt - 30m, resolvedAt ?? now]` containing `incident`, `windowStart`, `windowEnd`, `checksRetentionExpired`, `initialState` (from the latest check prior to `windowStart`), `checks`, `deploys`, and chronologically sorted `events`.

## Deploys

### `POST /api/deploys` (HMAC signature)

Verifies `x-blackbox-signature` (or `x-hub-signature-256`) as `sha256=<hex>` over the raw request body using `DEPLOY_WEBHOOK_SECRET` in constant time (`401 INVALID_SIGNATURE` if invalid).

- **201 Created**: First delivery stores the deploy (`{ deploy, duplicate: false }`) and emits `deploy.recorded` over SSE.
- **200 OK**: Duplicate `{ serviceId, commitSha, deployedAt }` delivery returns `{ deploy, duplicate: true }` without storing a duplicate.

## Events

### `GET /api/events`

Server-Sent Events (`text/event-stream`) stream emitting `connected`, `service.created`, `service.updated`, `service.deleted`, `check.recorded`, `incident.opened`, and `incident.resolved`, plus `: ping` heartbeats.
